// Scheduling videos. Nothing is sent unless you press Schedule and confirm it on screen.
import fs from 'node:fs';
import path from 'node:path';

export async function uploadToStorage(command, filePath, fetchFn = fetch) {
  const packed = /'([A-Za-z0-9+/=]{100,})'\s*$/.exec(command)?.[1];
  if (!packed) throw new Error('vidIQ changed how uploads work');
  const { startUrl, contentType } = JSON.parse(Buffer.from(packed, 'base64').toString('utf8'));
  const url = new URL(startUrl);
  if (url.origin !== 'https://storage.googleapis.com') throw new Error('Unexpected upload address');
  const bytes = fs.readFileSync(filePath);
  const start = await fetchFn(url.href, { method: 'POST', headers: { 'x-goog-resumable': 'start', 'x-upload-content-type': contentType, 'x-upload-content-length': String(bytes.length) } });
  const session = start.headers.get('location');
  if (!session || new URL(session).origin !== url.origin) throw new Error(`Upload did not start (${start.status})`);
  const put = await fetchFn(session, { method: 'PUT', body: bytes, headers: { 'content-range': `bytes 0-${bytes.length - 1}/${bytes.length}` } });
  if (!put.ok) throw new Error(`Upload failed (${put.status})`);
}

export function createPosts({ file, videoDir, call, upload = uploadToStorage, onChange = () => {}, wait = 5000 }) {
  let data = { accounts: [], posts: [] };
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  let busy = false;
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(file + '.tmp', file);
    onChange();
  };
  // A post still marked as sending was cut off by a restart, so its fate is unknown.
  for (const p of data.posts) if (p.state === 'sending') Object.assign(p, { state: 'problem', note: 'Interrupted. Check vidIQ before sending it again.' });

  const videos = () => { try { return fs.readdirSync(videoDir).filter(f => /\.mp4$/i.test(f)).sort(); } catch { return []; } };
  const snapshot = () => ({ busy, videos: videos(), accounts: data.accounts, posts: data.posts.slice(-30).reverse() });

  async function loadAccounts() {
    const found = [];
    for (const platform of ['INSTAGRAM', 'YOUTUBE']) found.push(...(await call('vidiq_social_account_list', { platform })).accounts);
    data.accounts = found.filter(a => a.canPublish)
      .map(a => ({ platform: a.platform, platformAccountId: a.platformAccountId, name: a.displayName || a.username }));
  }

  async function send(post, filePath, destinations) {
    const step = note => { post.note = note; save(); };
    step('Uploading the video');
    const up = await call('vidiq_video_upload', { localFile: { path: filePath.replaceAll('\\', '/'), sizeBytes: fs.statSync(filePath).size, contentType: 'video/mp4' } });
    await upload(up.command, filePath);
    let ready = false;
    for (let i = 0; i < 10 && !ready; i++) {
      ready = (await call('vidiq_video_upload', { uploadId: up.uploadId })).status === 'ready';
      if (!ready) await new Promise(r => setTimeout(r, wait));
    }
    if (!ready) throw new Error('vidIQ is still processing the video');

    step('Preparing the post');
    const draft = await call('vidiq_social_post_draft_create', { media: [{ type: 'video', id: up.uploadId }], destinations });
    if (!draft.ready) throw new Error(draft.destinations?.find(d => d.issue)?.issue.message ?? 'vidIQ refused the post');
    // What goes out must be what you confirmed.
    const same = draft.destinations.length === destinations.length && destinations.every(want => draft.destinations.some(got =>
      got.platformAccountId === want.platformAccountId && got.text === want.text && Date.parse(got.scheduledFor) === Date.parse(want.publishAt)));
    if (!same) throw new Error('The draft did not match what you confirmed, so nothing was scheduled');

    step('Scheduling');
    post.postId = draft.postId;
    const done = await call('vidiq_social_post_publish', { postId: draft.postId, revision: draft.revision });
    Object.assign(post, { state: 'scheduled', note: '', results: results(done) });
    save();
  }

  const results = r => (r.destinations ?? []).map(d => ({ platform: d.platform, status: d.status, url: /^https:\/\//.test(d.postUrl ?? '') ? d.postUrl : null, reason: d.failureReason ?? null }));

  function schedule({ video, title, caption, at, confirmed, only }) {
    if (confirmed !== true) throw new Error('Confirm the post first');
    if (busy) throw new Error('Another post is still being sent');
    if (!videos().includes(video)) throw new Error('Pick a video from the list');
    title = String(title ?? '').trim();
    caption = String(caption ?? '').trim();
    if (!title || title.length > 100 || /[<>]/.test(title)) throw new Error('The title needs 1 to 100 characters, without < or >');
    if (!caption || caption.length > 2000) throw new Error('Write a caption of up to 2000 characters');
    if (!(Date.parse(at) > Date.now() + 5 * 60 * 1000)) throw new Error('Pick a time at least 5 minutes from now');
    if (!data.accounts.length) throw new Error('No accounts found yet. Press Check status first.');
    const publishAt = new Date(at).toISOString();
    const accounts = Array.isArray(only) ? data.accounts.filter(a => only.includes(a.platform)) : data.accounts;
    if (!accounts.length) throw new Error('No accounts found yet. Press Check status first.');
    const destinations = accounts.map(a => ({ platform: a.platform, platformAccountId: a.platformAccountId, publishAt, text: caption, ...(a.platform === 'YOUTUBE' ? { title } : {}) }));
    const post = { video, title, caption, at: publishAt, state: 'sending', note: 'Starting', results: [] };
    data.posts.push(post);
    busy = true;
    save();
    const job = send(post, path.join(videoDir, video), destinations)
      .catch(e => {
        // After the publish step has begun, a lost answer does not mean nothing was scheduled.
        const unsure = post.note === 'Scheduling';
        Object.assign(post, { state: 'problem', note: (unsure ? 'May or may not be scheduled, so check vidIQ first. ' : 'Not scheduled. ') + e.message });
      })
      .finally(() => { busy = false; save(); });
    return { job };
  }

  async function refresh() {
    if (busy) throw new Error('Wait for the current post to finish');
    busy = true;
    onChange();
    try {
      await loadAccounts();
      for (const p of data.posts.filter(p => p.postId && p.state === 'scheduled').slice(-8)) {
        p.results = results(await call('vidiq_social_post_status', { postId: p.postId }));
        if (p.results.length && p.results.every(d => d.status === 'completed')) p.state = 'posted';
      }
    } finally { busy = false; save(); }
  }

  // A post that went out another way (the backup poster), so it shows up with the rest.
  function record({ video, title, caption, platform, url, via }) {
    data.posts.push({ video, title, caption, at: new Date().toISOString(), state: 'posted', via, note: '', results: [{ platform, status: 'completed', url: url ?? null, reason: null }] });
    save();
  }

  return { snapshot, schedule, refresh, record };
}
