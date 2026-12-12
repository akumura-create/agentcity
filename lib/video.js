// Turns an approved script into a vertical short built for retention: a hook in the first second,
// a split screen (story on top, a moving "satisfying" loop below), big word-by-word captions,
// quick punch-in cuts with a whoosh, a progress bar, and an ending that loops back to the start.
// It only makes the file. Posting is a separate step that you confirm on screen.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { extractJson } from './engine.js';

export const SCREENS = ['card', 'today', 'tick', 'progress', 'more'];
export const STYLES = ['story', 'list', 'pov'];

export const planPrompt = body => `Turn this approved draft into short vertical videos (Shorts, Reels, TikTok) that people watch to the end. There is no filming.
How the format works: the top half shows a scene, the bottom half shows a calm looping animation, and big captions appear 2 or 3 words at a time as the voice speaks.
Write for retention:
- Scene 1 is the hook. Its "say" is at most 9 words and creates a question the viewer needs answered (a bold claim, a mistake, a surprising number that is true, or "POV: ..."). No greetings, no brand name first.
- Every next scene adds one new thing and is short (one sentence, at most 22 words). Build up to a payoff; put a small twist before the end.
- The last scene pays off, then its last words lead back into the first line so the video loops.
- Plain spoken English, a bit fast and lively. No hashtags or emojis in "say".
Each scene shows one of: "card" (a big headline), "today" (the app's checklist), "tick" (a habit gets ticked), "progress" (the progress view), "more" (settings, export, unlock). Use "card" for everything if the business is not the habit tracker app.
"cap" is the headline shown for that scene: at most 5 words. "hot" is one word from "say" to highlight in colour.
Keep only claims that are true according to the business description. Drop anything unverified, notes to the owner, and anything that needs a camera.
Make one video per script in the draft, at most 3, each 5 to 9 scenes, 25 to 45 seconds when spoken. "style" is "story", "list" or "pov".
Reply with only JSON: {"videos":[{"title":"under 80 characters","caption":"social caption with 3 hashtags; say 'link in bio', no web address","style":"story","scenes":[{"screen":"card","cap":"...","say":"...","hot":"..."}]}]}

The draft:
${body.slice(0, 8000)}`;

const line = (s, n) => String(s ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

export function parsePlan(text) {
  const videos = (extractJson(text)?.videos ?? []).slice(0, 3).map(v => ({
    title: line(v.title, 90),
    caption: line(v.caption, 600),
    style: STYLES.includes(v.style) ? v.style : 'story',
    scenes: (Array.isArray(v.scenes) ? v.scenes : []).slice(0, 10)
      .map(s => ({ screen: SCREENS.includes(s.screen) ? s.screen : 'card', cap: line(s.cap, 70), say: line(s.say, 200), hot: line(s.hot, 30) }))
      .filter(s => s.cap && s.say),
  })).filter(v => v.title && v.caption && v.scenes.length >= 2);
  if (!videos.length) throw new Error('No usable video could be made from that draft');
  return videos;
}

// Splits spoken text into caption chunks of up to 3 words, breaking after punctuation,
// and gives each word a start and end time spread over the spoken length.
export function timeWords(say, seconds, start = 0) {
  const words = say.split(/\s+/).filter(Boolean);
  const weight = words.map(w => w.replace(/[^\p{L}\p{N}]/gu, '').length + 2 + (/[.,!?;:]$/.test(w) ? 3 : 0));
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  let t = start;
  const timed = words.map((w, i) => { const d = seconds * weight[i] / total; const x = { w, s: t, e: t + d }; t += d; return x; });
  const chunks = [];
  let cur = [];
  for (const x of timed) {
    cur.push(x);
    if (cur.length === 3 || /[.,!?;:]$/.test(x.w)) { chunks.push(cur); cur = []; }
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

// Length of a PCM wav file, read from its header.
export function wavSeconds(buf) {
  let rate = 0;
  for (let o = 12; o + 8 <= buf.length;) {
    const id = buf.toString('ascii', o, o + 4), size = buf.readUInt32LE(o + 4);
    if (id === 'fmt ') rate = buf.readUInt32LE(o + 16);
    if (id === 'data') return rate ? Math.min(size, buf.length - o - 8) / rate : 0;
    o += 8 + size + (size % 2);
  }
  return 0;
}

const exec = promisify(execFile);
const dayKey = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const habit = (name, skip) => ({ name, days: [0, 1, 2, 3, 4, 5, 6], created: dayKey(34), done: Object.fromEntries([...Array(35).keys()].filter(n => n && !skip.includes(n)).map(n => [dayKey(n), 1])) });
const SEED = { goals: [{ name: 'Get healthy', habits: [habit('Walk 20 minutes', [3, 9]), habit('Water with breakfast', [5]), habit('Lights out by 11', [2, 4, 11])] }], reviews: [], paid: false };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const STAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'stage.html'), 'utf8');
const FPS = 30, GAP = 0.18, VOICE = 'af_heart';

// Kokoro voice, loaded on first use so the city still runs without the video tools installed.
let voice;
async function kokoro(text, wav) {
  const { KokoroTTS } = await import('kokoro-js');
  voice ??= await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
  await (await voice.generate(text, { voice: VOICE, speed: 1.1 })).save(wav);
}

async function tools() {
  try {
    const { chromium } = await import('playwright-core');
    const ffmpeg = (await import('ffmpeg-static')).default;
    return { chromium, ffmpeg, channel: 'msedge' };
  } catch { throw new Error('Video tools are missing. Run npm install in the agent-city folder.'); }
}

// Pictures of the real app for scenes that show it. Card scenes are drawn by the stage itself.
async function appShots(context, scenes, siteDir, tmp) {
  const shots = {};
  if (!scenes.some(s => s.screen !== 'card') || !siteDir || !fs.existsSync(siteDir)) return shots;
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const target = path.join(siteDir, url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname);
    if (url.hostname !== 'app.test' || !target.startsWith(siteDir + path.sep) || !fs.existsSync(target)) return route.abort();
    return route.fulfill({ body: fs.readFileSync(target), contentType: MIME[path.extname(target)] ?? 'application/octet-stream' });
  });
  await context.addInitScript(d => { try { localStorage.setItem('freshstart.v1', d); } catch { /* no storage */ } }, JSON.stringify(SEED));
  const app = await context.newPage();
  await app.setViewportSize({ width: 432, height: 560 });
  try { await app.goto('http://app.test/app/', { timeout: 15000 }); } catch { return shots; }
  for (const [i, s] of scenes.entries()) {
    if (s.screen === 'card') continue;
    try {
      const tab = { today: 'Today', tick: 'Today', progress: 'Progress', more: 'More' }[s.screen];
      await app.getByRole('button', { name: tab, exact: true }).first().click({ timeout: 2000 });
      if (s.screen === 'tick') await app.locator('button.habit[aria-pressed="false"]').first().click({ timeout: 1000 }).catch(() => {});
      const png = path.join(tmp, `shot-${i}.png`);
      await app.screenshot({ path: png });
      shots[i] = `data:image/png;base64,${fs.readFileSync(png).toString('base64')}`;
    } catch { /* falls back to a card */ }
  }
  await app.close();
  return shots;
}

export async function render(video, file, siteDir, { tts = kokoro, kit } = {}) {
  const { chromium, ffmpeg, channel } = kit ?? await tools();
  const run = args => exec(ffmpeg, ['-v', 'error', '-y', ...args], { windowsHide: true, maxBuffer: 1 << 24 });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cityvid-'));
  const browser = await chromium.launch(channel ? { channel } : {});
  try {
    // 1. Voice, one take per scene, and the timeline it gives us.
    const timeline = [];
    let t = 0.25;
    const wavs = [];
    for (const [i, s] of video.scenes.entries()) {
      const wav = path.join(tmp, `${i}.wav`);
      await tts(s.say, wav);
      const sec = Math.max(0.6, wavSeconds(fs.readFileSync(wav)));
      timeline.push({ ...s, start: t, end: t + sec + GAP, chunks: timeWords(s.say, sec, t) });
      wavs.push({ wav, at: t });
      t += sec + GAP;
    }
    const total = t + 0.35;

    // 2. Sound: voice up front, a soft whoosh on every cut, optional music bed from assets/music.
    const whoosh = path.join(tmp, 'whoosh.wav');
    await run(['-f', 'lavfi', '-i', 'anoisesrc=d=0.32:c=pink:a=0.6', '-af', 'highpass=f=600,lowpass=f=6000,afade=t=in:d=0.12,afade=t=out:st=0.12:d=0.2,volume=0.22', '-ar', '48000', '-ac', '2', whoosh]);
    const inputs = [], filters = [], mix = [];
    wavs.forEach(({ wav, at }, i) => {
      inputs.push('-i', wav);
      filters.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(at * 1000)}|${Math.round(at * 1000)}[v${i}]`);
      mix.push(`[v${i}]`);
    });
    timeline.slice(1).forEach((s, k) => {
      const n = inputs.length / 2;
      inputs.push('-i', whoosh);
      const ms = Math.max(0, Math.round((s.start - 0.12) * 1000));
      filters.push(`[${n}:a]adelay=${ms}|${ms}[w${k}]`);
      mix.push(`[w${k}]`);
    });
    const musicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'music');
    const tracks = fs.existsSync(musicDir) ? fs.readdirSync(musicDir).filter(f => /\.(mp3|wav|m4a)$/i.test(f)) : [];
    if (tracks.length) {
      const n = inputs.length / 2;
      inputs.push('-stream_loop', '-1', '-i', path.join(musicDir, tracks[Math.floor(Math.random() * tracks.length)]));
      filters.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.16,afade=t=out:st=${(total - 1).toFixed(2)}:d=1[m]`);
      mix.push('[m]');
    }
    const audio = path.join(tmp, 'audio.wav');
    filters.push(`${mix.join('')}amix=inputs=${mix.length}:normalize=0:duration=longest,atrim=0:${total.toFixed(2)},apad=whole_dur=${total.toFixed(2)}[out]`);
    await run([...inputs, '-filter_complex', filters.join(';'), '-map', '[out]', '-ar', '48000', '-ac', '2', audio]);

    // 3. Pictures: draw every frame on the stage page and pipe them to the encoder.
    const context = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, colorScheme: 'dark', serviceWorkers: 'block' });
    const shots = await appShots(context, video.scenes, siteDir, tmp);
    const stage = await context.newPage();
    await stage.route('**/*', route => route.request().url().startsWith('data:') ? route.continue() : route.abort());
    await stage.setContent(STAGE);
    await stage.evaluate(d => window.setup(d), { title: video.title, style: video.style ?? 'story', total, scenes: timeline.map((s, i) => ({ ...s, shot: shots[i] ?? null })) });

    fs.mkdirSync(path.dirname(file), { recursive: true });
    const enc = spawn(ffmpeg, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-i', audio,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '160k',
      '-shortest', '-movflags', '+faststart', file], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    enc.stderr.on('data', d => { err += d; });
    const done = new Promise((resolve, reject) => enc.on('close', code => code ? reject(new Error(`Encoding failed: ${err.slice(0, 300)}`)) : resolve()));
    enc.stdin.on('error', () => {});
    const frames = Math.ceil(total * FPS);
    for (let f = 0; f < frames; f++) {
      await stage.evaluate(time => window.draw(time), f / FPS);
      const jpg = await stage.screenshot({ type: 'jpeg', quality: 88 });
      if (!enc.stdin.write(jpg)) await new Promise(r => enc.stdin.once('drain', r));
    }
    enc.stdin.end();
    await done;
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export function createStudio({ ask, videoDir, siteDir, renderVideo = render, onChange = () => {}, log = () => {}, onVideo = () => {} }) {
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
        onVideo({ name: base + '.mp4', title: v.title, caption: v.caption, ventureId: item.ventureId ?? '', design: item.design ?? '' });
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
