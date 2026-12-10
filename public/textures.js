// Every picture in the city is painted here, on small canvases. No image files, nothing downloaded.
import * as THREE from 'three';

function canvas(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Repeatable "random", so the city looks the same on every visit.
export function seeded(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

// Office and apartment windows: mostly dark glass, whole lit floors, a few warm homes and screens.
export function windowsTexture(cols, rows, seed, lit = 0.42) {
  const rand = seeded(seed);
  const W = 10, H = 14;
  return canvas(cols * W, rows * H, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    const tones = ['#cfe3ff', '#e9f1ff', '#ffe2b0', '#ffd08a', '#9fdcff', '#ff9ccf'];
    for (let y = 0; y < rows; y++) {
      const office = rand() < 0.18, dark = rand() < 0.25;
      const floorTone = tones[Math.floor(rand() * 2)];
      for (let x = 0; x < cols; x++) {
        const on = office ? rand() < 0.92 : !dark && rand() < lit;
        if (!on) { g.fillStyle = '#05070d'; g.fillRect(x * W + 1, y * H + 2, W - 2, H - 4); continue; }
        const tone = office ? floorTone : tones[Math.floor(rand() * (rand() < 0.85 ? 4 : 6))];
        const k = 0.35 + rand() * 0.65;
        g.globalAlpha = k;
        g.fillStyle = tone;
        g.fillRect(x * W + 1, y * H + 2, W - 2, H - 4);
        if (!office && rand() < 0.4) { g.fillStyle = '#000'; g.globalAlpha = 0.5; g.fillRect(x * W + 1, y * H + 2, (W - 2) * rand(), H - 4); }
        g.globalAlpha = 1;
      }
    }
  });
}

export function signTexture(text, color, vertical) {
  const chars = [...text];
  const w = vertical ? 96 : 64 + chars.length * 72, h = vertical ? 36 + chars.length * 78 : 112;
  const t = canvas(w, h, g => {
    g.fillStyle = '#05060cf0';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = color; g.lineWidth = 4; g.shadowColor = color; g.shadowBlur = 12;
    g.strokeRect(7, 7, w - 14, h - 14);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '600 60px "Yu Gothic", "Meiryo", "Hiragino Sans", "Noto Sans JP", sans-serif';
    chars.forEach((ch, i) => {
      const x = vertical ? w / 2 : 68 + i * 72, y = vertical ? 58 + i * 78 : h / 2 + 2;
      for (const blur of [24, 6]) { g.shadowBlur = blur; g.fillStyle = blur > 10 ? color : '#ffffff'; g.fillText(ch, x, y); }
    });
  });
  return { texture: t, ratio: w / h };
}

// Ad screens: a gradient, a big word and some small print, drawn once per screen.
export function billboardTexture(seed, title, sub, a, b) {
  const rand = seeded(seed);
  return canvas(512, 288, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, a); grad.addColorStop(1, b);
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.18;
    for (let i = 0; i < 14; i++) { g.fillStyle = '#fff'; g.beginPath(); g.arc(rand() * w, rand() * h, 10 + rand() * 90, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.font = '800 92px "Segoe UI", "Yu Gothic", sans-serif';
    g.fillText(title, 30, 150);
    g.font = '600 30px "Segoe UI", "Yu Gothic", sans-serif';
    g.globalAlpha = 0.85; g.fillText(sub, 34, 205);
    g.fillRect(34, 232, 120, 6);
  });
}

export function glowTexture() {
  return canvas(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.3, 'rgba(255,255,255,.32)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

// Smoggy night sky over an industrial city: green-grey haze lit from below by reactors.
export function skyTexture() {
  return canvas(1024, 512, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#020403'); sky.addColorStop(0.4, '#06100c'); sky.addColorStop(0.62, '#0f2019'); sky.addColorStop(0.8, '#1f2a1c'); sky.addColorStop(1, '#2e2a1a');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    const rand = seeded(7);
    g.globalAlpha = 0.06;
    for (let i = 0; i < 70; i++) {
      g.fillStyle = rand() < 0.7 ? '#5cffaa' : '#ffb15c';
      g.beginPath(); g.ellipse(rand() * w, h * (0.45 + rand() * 0.35), 80 + rand() * 220, 14 + rand() * 34, 0, 0, 7); g.fill();
    }
  });
}

// Riveted steel deck plates, worn and a little rusty.
export function plateTexture() {
  const rand = seeded(19);
  const t = canvas(1024, 1024, (g, w) => {
    g.fillStyle = '#1b1e1f'; g.fillRect(0, 0, w, w);
    const P = 128;
    for (let y = 0; y < w; y += P) for (let x = 0; x < w; x += P) {
      const k = 22 + Math.floor(rand() * 14);
      g.fillStyle = `rgb(${k},${k + 3},${k + 3})`; g.fillRect(x + 2, y + 2, P - 4, P - 4);
      g.fillStyle = '#0b0c0d'; g.fillRect(x, y, P, 2); g.fillRect(x, y, 2, P);
      g.fillStyle = '#3a3d3e';
      for (const [rx, ry] of [[10, 10], [P - 12, 10], [10, P - 12], [P - 12, P - 12]]) { g.beginPath(); g.arc(x + rx, y + ry, 3, 0, 7); g.fill(); }
      if (rand() < 0.3) { g.globalAlpha = 0.25; g.fillStyle = '#6b3a1c'; g.beginPath(); g.ellipse(x + rand() * P, y + rand() * P, 10 + rand() * 40, 6 + rand() * 20, rand() * 3, 0, 7); g.fill(); g.globalAlpha = 1; }
    }
    for (let i = 0; i < 6000; i++) { g.fillStyle = rand() < 0.5 ? '#ffffff07' : '#00000028'; g.fillRect(rand() * w, rand() * w, 1 + rand() * 2, 1 + rand() * 2); }
    // puddles let the mirror underneath show through
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 55; i++) {
      const x = rand() * w, y = rand() * w, r = 20 + rand() * 80;
      const p = g.createRadialGradient(x, y, 0, x, y, r);
      p.addColorStop(0, 'rgba(0,0,0,.8)'); p.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = p; g.beginPath(); g.ellipse(x, y, r * 1.6, r, rand() * 3, 0, 7); g.fill();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Soft smoke puff for reactor stacks.
export function smokeTexture() {
  return canvas(128, 128, g => {
    const rand = seeded(3);
    for (let i = 0; i < 18; i++) {
      const x = 34 + rand() * 60, y = 34 + rand() * 60, r = 16 + rand() * 30;
      const p = g.createRadialGradient(x, y, 0, x, y, r);
      p.addColorStop(0, 'rgba(200,210,205,.22)'); p.addColorStop(1, 'rgba(200,210,205,0)');
      g.fillStyle = p; g.fillRect(0, 0, 128, 128);
    }
  });
}

// Warm wooden floor boards for the rooms.
export function woodTexture() {
  const rand = seeded(23);
  const t = canvas(256, 256, (g, w) => {
    for (let y = 0; y < w; y += 32) {
      const k = rand();
      g.fillStyle = `rgb(${120 + k * 30},${78 + k * 20},${48 + k * 12})`; g.fillRect(0, y, w, 31);
      g.fillStyle = '#00000033'; g.fillRect(0, y + 31, w, 1);
      g.fillRect(Math.floor(rand() * w), y, 1, 31);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Wet asphalt: dark, slightly blotchy, used as a translucent layer over the mirror so puddles show.
export function streetTexture() {
  const rand = seeded(11);
  const t = canvas(1024, 1024, (g, w) => {
    g.fillStyle = '#0b0d14'; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = rand() < 0.5 ? '#ffffff06' : '#00000030';
      g.fillRect(rand() * w, rand() * w, 1 + rand() * 3, 1 + rand() * 3);
    }
    // puddles: transparent holes let the reflection through
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 70; i++) {
      const x = rand() * w, y = rand() * w, r = 20 + rand() * 90;
      const p = g.createRadialGradient(x, y, 0, x, y, r);
      p.addColorStop(0, 'rgba(0,0,0,.85)'); p.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = p; g.beginPath(); g.ellipse(x, y, r * 1.6, r, rand() * 3, 0, 7); g.fill();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
