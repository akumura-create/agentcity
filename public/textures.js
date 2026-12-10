// Every picture in the city is painted here, on small canvases.
import * as THREE from 'three';

function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Repeatable "random", so the city looks the same on every visit.
export function seeded(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

export function windowsTexture(cols, rows, seed, lit = 0.55) {
  const rand = seeded(seed);
  const t = canvas(cols * 12, rows * 14, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    const warm = ['#ffcf7a', '#ffb35c', '#ffe3a8', '#8fe8ff', '#ff8ec4'];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const on = rand() < lit;
      g.fillStyle = on ? warm[Math.floor(rand() * (rand() < 0.8 ? 3 : 5))] : '#141a33';
      g.fillRect(x * 12 + 3, y * 14 + 3, 7, 8);
      if (on) { g.fillStyle = '#00000055'; g.fillRect(x * 12 + 6, y * 14 + 3, 1, 8); }
    }
  });
  t.magFilter = THREE.NearestFilter;
  return t;
}

export function signTexture(text, color, vertical) {
  const chars = [...text];
  const w = vertical ? 96 : 64 + chars.length * 72, h = vertical ? 36 + chars.length * 78 : 112;
  const t = canvas(w, h, g => {
    g.fillStyle = '#0a0b1ee6';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = color; g.lineWidth = 5; g.shadowColor = color; g.shadowBlur = 14;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 62px "Yu Mincho", "MS Mincho", serif';
    chars.forEach((ch, i) => {
      const x = vertical ? w / 2 : 68 + i * 72, y = vertical ? 58 + i * 78 : h / 2 + 2;
      for (const blur of [22, 8]) { g.shadowBlur = blur; g.fillStyle = blur > 10 ? color : '#fff4fb'; g.fillText(ch, x, y); }
    });
  });
  return { texture: t, ratio: w / h };
}

export function glowTexture() {
  return canvas(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.35, 'rgba(255,255,255,.35)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

export function skyTexture() {
  return canvas(1024, 512, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#05071a'); sky.addColorStop(0.45, '#171646'); sky.addColorStop(0.72, '#4a2566'); sky.addColorStop(1, '#b0457a');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    const rand = seeded(7);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(255,240,220,${0.2 + rand() * 0.7})`;
      g.fillRect(rand() * w, rand() * h * 0.5, 1.4, 1.4);
    }
  });
}

export function streetTexture() {
  const rand = seeded(11);
  const t = canvas(512, 512, (g, w) => {
    g.fillStyle = '#171a2e'; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 5000; i++) {
      g.fillStyle = rand() < 0.5 ? '#ffffff09' : '#00000022';
      g.fillRect(rand() * w, rand() * w, 2 + rand() * 3, 2 + rand() * 3);
    }
    g.strokeStyle = '#ffffff0d'; g.lineWidth = 1;
    for (let p = 0; p <= w; p += 32) {
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, w); g.moveTo(0, p); g.lineTo(w, p); g.stroke();
    }
  });
  return t;
}

// ---- Pixel people -------------------------------------------------------
// 20x28 pixel chibis: big head, bright eyes, one signature item each.
const LOOKS = {
  atlas:  { hair: '#e8e4f2', skin: '#ffd9bd', extra: 'cap' },
  forge:  { hair: '#c4532f', skin: '#e8b48f', extra: 'goggles' },
  scout:  { hair: '#3b2a52', skin: '#ffd9bd', extra: 'scarf' },
  quill:  { hair: '#f0a8c8', skin: '#ffe0c7', extra: 'beret' },
  maple:  { hair: '#8a4b2a', skin: '#ffd9bd', extra: 'apron' },
  echo:   { hair: '#37c9c0', skin: '#f3c3a0', extra: 'phones' },
  ledger: { hair: '#2a2f45', skin: '#ffd9bd', extra: 'glasses' },
};

function paintPerson(g, id, color, step) {
  const look = LOOKS[id] ?? { hair: '#4a3426', skin: '#ffd9bd', extra: '' };
  const px = (c, x, y, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const dark = '#14102a';
  // legs and boots, alternating while walking
  const l = step === 1 ? -1 : 0, r = step === 2 ? -1 : 0;
  px(dark, 6, 22 + l, 4, 5); px(dark, 11, 22 + r, 4, 5);
  px('#6a4a3a', 6, 26 + l, 4, 1); px('#6a4a3a', 11, 26 + r, 4, 1);
  // coat
  px(dark, 4, 14, 13, 10); px(color, 5, 15, 11, 8); px(color, 4, 20, 13, 3);
  px('#00000040', 13, 15, 3, 8); px('#ffffff55', 6, 15, 2, 6); px('#e9c46a', 10, 16, 1, 6);
  // arms
  px(color, 3, 16 + l, 2, 5); px(color, 16, 16 + r, 2, 5);
  px(look.skin, 3, 21 + l, 2, 2); px(look.skin, 16, 21 + r, 2, 2);
  // head
  px(dark, 3, 3, 15, 12); px(look.skin, 5, 6, 11, 8);
  px(look.hair, 4, 3, 13, 4); px(look.hair, 4, 6, 2, 7); px(look.hair, 15, 6, 2, 7);
  px(look.hair, 7, 7, 3, 1); px(look.hair, 12, 7, 2, 1); px('#ffffff55', 6, 4, 5, 1);
  // eyes with a catchlight, and blush
  px(dark, 7, 9, 2, 3); px(dark, 12, 9, 2, 3); px('#fff', 7, 9); px('#fff', 12, 9);
  px('#ff8fa8', 6, 12, 2, 1); px('#ff8fa8', 13, 12, 2, 1);
  switch (look.extra) {
    case 'cap': px(dark, 4, 1, 13, 4); px(color, 5, 1, 11, 3); px('#ffd36b', 10, 2, 2, 1); px(color, 3, 14, 3, 12); break;
    case 'goggles': px('#caa24a', 5, 4, 11, 2); px('#8fe8ff', 6, 4, 3, 2); px('#8fe8ff', 12, 4, 3, 2); break;
    case 'scarf': px('#ff5d73', 5, 14, 11, 2); px('#ff5d73', 15, 15, 3, 6); break;
    case 'beret': px(color, 4, 1, 12, 4); px(color, 6, 0, 7, 1); px(dark, 10, 0, 1, 1); break;
    case 'apron': px('#fff1dc', 7, 17, 7, 7); px('#ff8fa8', 9, 19, 3, 2); break;
    case 'phones': px(dark, 4, 2, 13, 2); px('#ff4fa3', 2, 8, 3, 5); px('#ff4fa3', 16, 8, 3, 5); break;
    case 'glasses': px('#e9c46a', 6, 8, 4, 1); px('#e9c46a', 11, 8, 4, 1); px('#e9c46a', 10, 9, 1, 1); px('#e9c46a', 6, 12, 4, 1); px('#e9c46a', 11, 12, 4, 1); break;
  }
}

export function personFrames(id, color) {
  return [0, 1, 2].map(step => {
    const t = canvas(21, 28, g => paintPerson(g, id, color, step));
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    return t;
  });
}

export function portraitUrl(id, color) {
  const c = document.createElement('canvas');
  c.width = 21; c.height = 18;
  paintPerson(c.getContext('2d'), id, color, 0);
  return c.toDataURL();
}
