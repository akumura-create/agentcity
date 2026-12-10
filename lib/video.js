// Turns an approved script into a vertical video: real app screens, captions and a voiceover.
// It only makes the file. Posting is a separate step that you confirm on screen.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { extractJson } from './engine.js';

export const SCREENS = ['card', 'today', 'tick', 'progress', 'more'];

export const planPrompt = body => `Turn this approved draft into videos our renderer can make. There is no filming.
Each scene is one of these screens: "card" (large text only), "today" (the app's checklist), "tick" (a habit gets ticked), "progress" (the progress view), "more" (settings, export, unlock).
Use "card" for everything if the business is not the habit tracker app.
Keep only claims that are true according to the business description. Drop anything unverified, any notes to the owner, and shot directions that need a camera.
Make one video per script in the draft, at most 3. Each has 3 to 6 scenes. "cap" is the on-screen text (at most 60 characters), "say" is the spoken line (at most 160).
Reply with only JSON: {"videos":[{"title":"under 80 characters","caption":"social caption with 3 hashtags; say 'link in bio', no web address","scenes":[{"screen":"card","cap":"...","say":"..."}]}]}

The draft:
${body.slice(0, 8000)}`;

const line = (s, n) => String(s ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

export function parsePlan(text) {
  const videos = (extractJson(text)?.videos ?? []).slice(0, 3).map(v => ({
    title: line(v.title, 90),
    caption: line(v.caption, 600),
    scenes: (Array.isArray(v.scenes) ? v.scenes : []).slice(0, 8)
      .map(s => ({ screen: SCREENS.includes(s.screen) ? s.screen : 'card', cap: line(s.cap, 70), say: line(s.say, 200) }))
      .filter(s => s.cap && s.say),
  })).filter(v => v.title && v.caption && v.scenes.length >= 2);
  if (!videos.length) throw new Error('No usable video could be made from that draft');
  return videos;
}

const exec = promisify(execFile);
const dayKey = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const habit = (name, skip) => ({ name, days: [0, 1, 2, 3, 4, 5, 6], created: dayKey(34), done: Object.fromEntries([...Array(35).keys()].filter(n => n && !skip.includes(n)).map(n => [dayKey(n), 1])) });
const SEED = { goals: [{ name: 'Get healthy', habits: [habit('Walk 20 minutes', [3, 9]), habit('Water with breakfast', [5]), habit('Lights out by 11', [2, 4, 11])] }], reviews: [], paid: false };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const CARD = '<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;background:linear-gradient(#0a4fb0,#3d9bff);display:grid;place-items:center;font-family:system-ui,sans-serif"><div id="cap" style="color:#fff;font-size:46px;font-weight:800;line-height:1.15;text-align:center;padding:36px"></div>';
const CAPTION_CSS = 'main{padding-top:210px;zoom:1.08}#cap{position:fixed;inset:52px 22px auto;z-index:9;font-size:33px;line-height:1.15;font-weight:800;text-align:center;background:var(--text);color:var(--bg);border-radius:18px;padding:18px}';

let voice;
export async function render(video, file, siteDir) {
  // Loaded on first use, so the city still runs without the video tools installed.
  let chromium, ffmpeg, KokoroTTS;
  try {
    ({ chromium } = await import('playwright-core'));
    ffmpeg = (await import('ffmpeg-static')).default;
    ({ KokoroTTS } = await import('kokoro-js'));
  } catch { throw new Error('Video tools are missing. Run npm install in the agent-city folder.'); }
  voice ??= await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
  const run = args => exec(ffmpeg, ['-v', 'error', '-y', ...args], { windowsHide: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cityvid-'));
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const context = await browser.newContext({ viewport: { width: 432, height: 768 }, deviceScaleFactor: 2.5, colorScheme: 'light', serviceWorkers: 'block' });
    // The app is read straight from disk and nothing else may load, so no web server is needed.
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      const target = path.join(siteDir, url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname);
      if (url.hostname !== 'app.test' || !target.startsWith(siteDir + path.sep) || !fs.existsSync(target)) return route.abort();
      return route.fulfill({ body: fs.readFileSync(target), contentType: MIME[path.extname(target)] ?? 'application/octet-stream' });
    });
    await context.addInitScript(d => { try { localStorage.setItem('freshstart.v1', d); } catch { /* card pages have no storage */ } }, JSON.stringify(SEED));
    const app = await context.newPage();
    if (video.scenes.some(s => s.screen !== 'card')) {
      await app.goto('http://app.test/app/');
      await app.addStyleTag({ content: CAPTION_CSS });
      await app.evaluate(() => document.body.append(Object.assign(document.createElement('div'), { id: 'cap' })));
    }
    const card = await context.newPage();
    await card.setContent(CARD);
    const parts = [];
    let ticked = 0;
    for (const [i, s] of video.scenes.entries()) {
      const page = s.screen === 'card' ? card : app;
      if (s.screen !== 'card') {
        const tab = { today: 'Today', tick: 'Today', progress: 'Progress', more: 'More' }[s.screen];
        await app.getByRole('button', { name: tab, exact: true }).first().click();
        if (s.screen === 'tick') await app.locator('button.habit[aria-pressed="false"]').first().click({ timeout: 1000 }).then(() => ticked++, () => {});
      }
      await page.locator('#cap').evaluate((n, t) => { n.textContent = t; }, s.cap);
      const png = path.join(tmp, `${i}.png`), wav = path.join(tmp, `${i}.wav`), mp4 = path.join(tmp, `${i}.mp4`);
      await page.screenshot({ path: png });
      await (await voice.generate(s.say, { voice: 'af_heart' })).save(wav);
      await run(['-loop', '1', '-framerate', '30', '-i', png, '-i', wav, '-af', 'apad=pad_dur=0.35', '-shortest', '-c:v', 'libx264', '-tune', 'stillimage',
        '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-fflags', '+shortest', '-max_interleave_delta', '100M', mp4]);
      parts.push(`file '${mp4.replaceAll('\\', '/')}'`);
    }
    const list = path.join(tmp, 'list.txt');
    fs.writeFileSync(list, parts.join('\n'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await run(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', file]);
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export function createStudio({ ask, videoDir, siteDir, renderVideo = render, onChange = () => {}, log = () => {} }) {
  const queue = [];
  let current = null, error = '', chain = Promise.resolve();
  // Title and caption are kept beside each video so the Posts form can fill itself in.
  const meta = name => { try { return JSON.parse(fs.readFileSync(path.join(videoDir, name.replace(/\.mp4$/i, '.json')), 'utf8')); } catch { return null; } };

  async function build(item) {
    current = item.title;
    error = '';
    onChange();
    try {
      const videos = parsePlan(await ask(planPrompt(item.body)));
      for (const [i, v] of videos.entries()) {
        const base = `city-${item.id}-${i + 1}`;
        await renderVideo(v, path.join(videoDir, base + '.mp4'), siteDir);
        fs.writeFileSync(path.join(videoDir, base + '.json'), JSON.stringify({ title: v.title, caption: v.caption }, null, 2));
        log(`Video ready: ${v.title}`);
        onChange();
      }
    } catch (e) {
      error = e.message;
      log(`Video failed: ${e.message}`);
    }
  }

  function make(item) {
    if (item.status !== 'approved') throw new Error('Approve the script first');
    if (/^<!doctype html/i.test(item.body)) throw new Error('That is a web page, not a script');
    if (queue.includes(item.id)) throw new Error('That video is already being made');
    queue.push(item.id);
    chain = chain.then(() => build(item)).finally(() => { queue.splice(queue.indexOf(item.id), 1); current = null; onChange(); });
    return chain;
  }

  return { make, meta, snapshot: () => ({ making: current, queued: queue.length, error }) };
}
