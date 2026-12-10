// A night-time Neo-Tokyo diorama: pixel people in a 3D city, with bloom and tilt-shift.
import * as THREE from 'three';
import { OrbitControls } from '/vendor/OrbitControls.js';
import { EffectComposer } from '/vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from '/vendor/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from '/vendor/jsm/postprocessing/OutputPass.js';
import { Reflector } from '/vendor/jsm/objects/Reflector.js';
import { windowsTexture, signTexture, glowTexture, skyTexture, streetTexture, personFrames, seeded } from '/textures.js';

// kanji sign and neon colour for each building
const PLACES = {
  atlas: ['本部', '#ffd36b'], forge: ['鍛冶屋', '#ff7a45'], scout: ['探偵社', '#4fe3ff'], quill: ['脚本堂', '#b58cff'],
  maple: ['雑貨店', '#ffb35c'], echo: ['放送局', '#ff4fa3'], ledger: ['帳簿屋', '#7dffb0'],
};

// Blurs the top and bottom of the frame like a miniature, and grades the colour.
const TiltShift = {
  uniforms: { tDiffuse: { value: null }, px: { value: new THREE.Vector2(1 / 1000, 1 / 800) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 px; varying vec2 vUv;
    void main(){
      float amount = smoothstep(0.22, 0.54, abs(vUv.y - 0.48)) * 3.6;
      vec4 sum = texture2D(tDiffuse, vUv);
      float total = 1.0;
      for (int i = 0; i < 16; i++) {
        float a = float(i) * 2.39996, r = sqrt(float(i) + 0.5) / 4.0;
        sum += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * r * amount * px * 3.0);
        total += 1.0;
      }
      vec3 c = sum.rgb / total;
      c = mix(c * vec3(0.92, 0.96, 1.12), c * vec3(1.08, 1.0, 0.92), smoothstep(0.05, 0.8, dot(c, vec3(0.33))));
      c *= 1.0 - 0.55 * smoothstep(0.35, 0.85, distance(vUv, vec2(0.5)));
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export function createCity(canvas, labelLayer, agents, onPick) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const ratio = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rand = seeded(2077);
  const scene = new THREE.Scene();
  const sky = skyTexture();
  scene.background = sky;
  scene.fog = new THREE.Fog(0x2a1b4a, 70, 150);

  const camera = new THREE.PerspectiveCamera(28, 1, 1, 400);
  camera.position.set(31, 34, 54);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 2.5, 1);
  controls.enableDamping = true;
  controls.minPolarAngle = 0.6;
  controls.maxPolarAngle = 1.32;
  controls.minDistance = 28;
  controls.maxDistance = 130;

  scene.add(new THREE.HemisphereLight(0x8c9bff, 0x2a1030, 1.5));
  const moon = new THREE.DirectionalLight(0xaebcff, 1.5);
  moon.position.set(-20, 34, 16);
  moon.castShadow = true;
  Object.assign(moon.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30 });
  moon.shadow.mapSize.set(2048, 2048);
  scene.add(moon);

  // ---- helpers ----
  const mats = new Map();
  const mat = color => mats.get(color) ?? mats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.05 })).get(color);
  const neon = (color, power = 2) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) });
  const cube = new THREE.BoxGeometry(1, 1, 1);
  function box(w, h, d, material, x, y, z, parent = scene) {
    const m = new THREE.Mesh(cube, typeof material === 'object' ? material : mat(material));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const glowMap = glowTexture();
  function glow(color, size, x, y, z, parent = scene, opacity = 0.65) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.set(size, size, 1);
    s.position.set(x, y, z);
    parent.add(s);
    return s;
  }
  function sign(text, color, height, x, y, z, parent, vertical = false) {
    const { texture, ratio: r } = signTexture(text, color, vertical);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(height * r, height), new THREE.MeshBasicMaterial({ map: texture, transparent: true, color: 0xcfcfcf }));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  function facade(w, h, d, body, seed, parent, y, glowing = 1.15) {
    const map = windowsTexture(Math.max(2, Math.round(w * 1.5)), Math.max(2, Math.round(h * 1.2)), seed);
    const wall = new THREE.MeshStandardMaterial({ color: body, roughness: 0.75, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glowing });
    const roof = mat(body);
    const m = new THREE.Mesh(cube, [wall, wall, roof, roof, wall, wall]);
    m.scale.set(w, h, d);
    m.position.set(0, y + h / 2, 0);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return wall;
  }

  // ---- wet street: a mirror seen through dark asphalt ----
  const mirror = new Reflector(new THREE.PlaneGeometry(52, 52), { textureWidth: 768, textureHeight: 768, color: 0x667799 });
  mirror.rotation.x = -Math.PI / 2;
  scene.add(mirror);
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(52, 52), new THREE.MeshStandardMaterial({ map: streetTexture(), transparent: true, opacity: 0.8, roughness: 0.5, depthWrite: false }));
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.position.y = 0.02;
  asphalt.receiveShadow = true;
  scene.add(asphalt);
  box(52, 2.4, 52, 0x0d0c22, 0, -1.25, 0);
  for (const s of [-1, 1]) {
    box(52.2, 0.12, 0.12, neon('#4fe3ff', 1.5), 0, -0.1, s * 26);
    box(0.12, 0.12, 52.2, neon('#ff4fa3', 1.5), s * 26, -0.1, 0);
  }
  for (const o of [-6.5, 6.5]) for (let t = -23; t <= 23; t += 3) {
    box(1.4, 0.02, 0.12, neon('#ffd9a0', 0.55), t, 0.04, o);
    box(0.12, 0.02, 1.4, neon('#ffd9a0', 0.55), o, 0.04, t);
  }

  // ---- the plaza: stone, torii gate, cherry trees, lanterns ----
  box(8.4, 0.16, 7, 0x3a3558, 0, 0.1, 12);
  const red = new THREE.MeshStandardMaterial({ color: 0xd8344a, emissive: 0x7a0f22, roughness: 0.6 });
  for (const x of [-2.9, 2.9]) box(0.42, 3.8, 0.42, red, x, 2, 16.4);
  box(7.6, 0.34, 0.6, red, 0, 3.95, 16.4);
  box(8.2, 0.2, 0.75, 0x171430, 0, 4.2, 16.4);
  box(6.4, 0.24, 0.36, red, 0, 3.2, 16.4);

  function sakura(x, z) {
    box(0.34, 1.7, 0.34, 0x3a2433, x, 0.85, z);
    const puff = new THREE.IcosahedronGeometry(1, 0);
    const pink = new THREE.MeshStandardMaterial({ color: 0xffa9cc, emissive: 0x6e1f48, flatShading: true });
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(puff, pink);
      m.position.set(x + (rand() - 0.5) * 2, 2 + rand() * 1.1, z + (rand() - 0.5) * 2);
      m.scale.setScalar(0.45 + rand() * 0.45);
      m.castShadow = true;
      scene.add(m);
    }
    glow(0xff7ab5, 4.5, x, 2.4, z, scene, 0.18);
  }
  for (const [x, z] of [[-18.5, 15], [9.1, 17], [-18.5, 6], [18.5, -6], [-18.5, -18], [18.5, 18], [6, -18.5], [-6, 18.8]]) sakura(x, z);

  const lanternGlow = [];
  function lanternLine(a, b, n) {
    const mid = a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, -0.9, 0));
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)), new THREE.LineBasicMaterial({ color: 0x1a1430 })));
    const shape = new THREE.SphereGeometry(0.28, 10, 8);
    const paper = neon('#ff7a45', 1.5);
    for (let i = 1; i <= n; i++) {
      const p = curve.getPoint(i / (n + 1));
      const lamp = new THREE.Mesh(shape, paper);
      lamp.scale.y = 1.25;
      lamp.position.copy(p).y -= 0.38;
      scene.add(lamp);
      lanternGlow.push(glow(0xff8a4a, 1.5, p.x, p.y - 0.38, p.z, scene, 0.5));
    }
  }
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const x of [-4.6, 4.6]) for (const z of [8.4, 15.6]) box(0.16, 3.6, 0.16, 0x241d3c, x, 1.8, z);
  lanternLine(v3(-4.6, 3.6, 8.4), v3(4.6, 3.6, 8.4), 7);
  lanternLine(v3(-4.6, 3.6, 8.4), v3(-4.6, 3.6, 15.6), 5);
  lanternLine(v3(4.6, 3.6, 8.4), v3(4.6, 3.6, 15.6), 5);
  for (const [color, x, z] of [[0xff8a4a, 0, 12], [0xff4fa3, -8, 3], [0x4fe3ff, 8, -4]]) {
    const light = new THREE.PointLight(color, 60, 20, 1.8);
    light.position.set(x, 3.5, z);
    scene.add(light);
  }

  // ---- street furniture ----
  function lamp(x, z) {
    box(0.14, 2.8, 0.14, 0x241d3c, x, 1.4, z);
    box(0.5, 0.3, 0.5, neon('#ffd9a0', 1.8), x, 2.9, z);
    glow(0xffc27a, 3, x, 2.9, z, scene, 0.4);
  }
  for (const x of [-8.1, 8.1]) for (const z of [-17, -4, 4, 18]) lamp(x, z);
  function vending(x, z, color) {
    box(0.9, 1.5, 0.6, 0x1b1836, x, 0.75, z);
    box(0.68, 0.7, 0.05, neon(color, 1.3), x, 0.98, z + 0.31);
    for (let i = -1; i <= 1; i++) box(0.12, 0.22, 0.06, 0x1b1836, x + i * 0.2, 0.98, z + 0.34);
    glow(new THREE.Color(color), 2.2, x, 0.9, z + 0.6, scene, 0.3);
  }
  vending(-8.4, 9.5, '#4fe3ff'); vending(-8.4, 10.7, '#ff4fa3'); vending(8.4, 3.2, '#7dffb0');

  // ramen cart with a red noren curtain
  const cart = new THREE.Group();
  cart.position.set(11.6, 0, 18.4);
  scene.add(cart);
  box(3, 1, 1.4, 0x5a2f2a, 0, 0.7, 0, cart);
  for (const x of [-1.4, 1.4]) box(0.12, 2.4, 0.12, 0x2a1a22, x, 1.4, 0.6, cart);
  box(3.5, 0.16, 2, 0x20183a, 0, 2.65, 0, cart);
  for (let i = -2; i <= 2; i++) box(0.5, 0.62, 0.04, red, i * 0.58, 2.24, 0.98, cart);
  sign('らーめん', '#ffb35c', 0.8, 0, 3.2, 0.9, cart);
  glow(0xffb35c, 5, 0, 1.6, 1, cart, 0.4);

  // ---- distant skyline ----
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2, r = 42 + rand() * 38;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    // keep the side facing the camera low so it never blocks the city
    const front = z > 6 && x > -14;
    const h = front ? 2 + rand() * 5 : 7 + rand() * 24, w = 3 + rand() * 5;
    const g = new THREE.Group();
    g.position.set(x, -14, z);
    scene.add(g);
    facade(w, h + 12, w, 0x14122e, 100 + i, g, 0, 0.5);
    if (!front && rand() < 0.35) box(0.3, 0.3, 0.3, neon(rand() < 0.5 ? '#ff4fa3' : '#4fe3ff', 3), 0, h + 12.5, 0, g);
  }

  // ---- monorail circling above ----
  const rail = new THREE.Mesh(new THREE.TorusGeometry(31, 0.16, 6, 160), mat(0x2b2752));
  rail.rotation.x = Math.PI / 2;
  rail.position.y = 2.6;
  scene.add(rail);
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2;
    box(0.4, 2.6, 0.4, 0x211d42, Math.cos(a) * 31, 1.3, Math.sin(a) * 31);
  }
  const train = [0, 1, 2, 3].map(i => {
    const car = new THREE.Group();
    box(1.1, 1, 2.8, 0xd8dcf5, 0, 0, 0, car);
    box(1.14, 0.34, 2.4, neon('#8fe8ff', 1.3), 0, 0.1, 0, car);
    if (!i) glow(0xffe3a8, 3, 0, 0, 1.6, car);
    scene.add(car);
    return car;
  });

  // ---- the buildings ----
  const spots = [[0, 0], [-12, -12], [0, -12], [12, -12], [-12, 0], [12, 0], [-12, 12], [12, 12]];
  const places = new Map();
  const pickable = [];
  const spinners = [];

  agents.slice(0, spots.length).forEach((a, i) => {
    const [x, z] = spots[i];
    const [kanji, hue] = PLACES[a.id] ?? ['商会', a.color];
    const boss = i === 0;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    scene.add(g);
    box(7.2, 0.24, 7.2, 0x2c2850, 0, 0.12, 0, g);
    for (const s of [-3.6, 3.6]) {
      box(7.2, 0.06, 0.08, neon(hue, 0.9), 0, 0.25, s, g);
      box(0.08, 0.06, 7.2, neon(hue, 0.9), s, 0.25, 0, g);
    }

    const walls = [];
    const eave = (w, y) => {
      box(w, 0.22, w, 0x171430, 0, y, 0, g);
      box(w + 0.08, 0.07, w + 0.08, neon(hue, 1.4), 0, y - 0.15, 0, g);
    };
    let h, front, wide;
    if (boss) {
      // a pagoda-style headquarters with a spinning hologram
      let y = 0.24;
      [[4.6, 3.4], [3.8, 2.6], [3, 2.2], [2.2, 1.8]].forEach(([w, th], k) => {
        walls.push(facade(w, th, w, 0x2a2658, 40 + k, g, y));
        y += th;
        eave(w + 1.1, y + 0.11);
        y += 0.22;
      });
      box(0.2, 2.4, 0.2, 0xd9b86a, 0, y + 1.2, 0, g);
      glow(0xffd36b, 5, 0, y + 2.6, 0, g);
      for (const [r, tilt] of [[2, 0.35], [2.6, -0.5]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 6, 64), neon('#4fe3ff', 1.8));
        ring.position.y = y + 1.6;
        ring.rotation.x = Math.PI / 2 + tilt;
        g.add(ring);
        spinners.push(ring);
      }
      h = y + 2; front = 2.3; wide = 4.6;
    } else {
      h = 3.8 + (i % 3) * 1.1; wide = 4.4; front = 1.8;
      const body = [0x2d2a5e, 0x3a2756, 0x22345c][i % 3];
      walls.push(facade(wide, h, 3.6, body, 10 + i, g, 0.24));
      box(wide + 0.5, 0.26, 4.1, 0x171430, 0, h + 0.37, 0, g);
      box(wide + 0.58, 0.07, 4.18, neon(hue, 1.4), 0, h + 0.22, 0, g);
      // rooftop clutter
      box(1.2, 0.6, 1, 0x4a4678, -1.2, h + 0.8, -0.6, g);
      box(0.8, 0.9, 0.8, 0x3a3664, 1.3, h + 0.95, -0.8, g);
      box(0.08, 2, 0.08, 0x57518c, 0.3, h + 1.5, -1.2, g);
      box(0.22, 0.22, 0.22, neon('#ff4f5e', 3), 0.3, h + 2.6, -1.2, g);
      sign(kanji.slice(0, 3), hue, Math.min(h - 1.2, 2.9), wide / 2 + 0.5, h / 2 + 0.8, front - 0.3, g, true);
    }
    // shopfront: awning, lit door, sign over it
    box(wide - 0.4, 0.14, 1, mat(new THREE.Color(a.color).getHex()), 0, 1.75, front + 0.45, g);
    box(1.5, 1.45, 0.08, neon('#ffd9a0', 0.85), 0, 0.98, front + 0.05, g);
    for (const s of [-0.38, 0.38]) box(0.7, 0.6, 0.06, mat(new THREE.Color(a.color).getHex()), s, 1.4, front + 0.12, g);
    sign(kanji, hue, 0.95, 0, 2.35, front + 0.12, g);
    glow(new THREE.Color(hue), 5.5, 0, 1.6, front + 1.2, g, 0.22);

    g.traverse(o => { o.userData.agentId = a.id; });
    pickable.push(g);

    // the person
    const frames = personFrames(a.id, a.color);
    const person = new THREE.Group();
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: frames[0], alphaTest: 0.5, color: 0xf4efff, fog: false }));
    sprite.center.set(0.5, 0);
    sprite.scale.set(2.5, 3.33, 1);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 16), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.45, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    person.add(sprite, shadow, glow(new THREE.Color(hue), 2.6, 0, 0.4, 0, person, 0.2));
    sprite.userData.agentId = a.id;
    const home = v3(x + 1.9, 0.25, z + 3.9);
    person.position.copy(home);
    scene.add(person);
    pickable.push(sprite);

    const ang = i / agents.length * Math.PI * 2;
    const meet = v3(Math.cos(ang) * 2.7, 0.2, 12 + Math.sin(ang) * 2.2);

    const label = document.createElement('button');
    label.className = 'label';
    label.textContent = a.name;
    label.addEventListener('click', () => onPick(a.id));
    labelLayer.append(label);

    places.set(a.id, { a, person, sprite, frames, home, meet, walls, label, state: 'idle', top: v3(x, h + (boss ? 1.8 : 1.8), z), phase: i * 1.7 });
  });

  // ---- rain and falling petals ----
  function particles(count, color, size, opacity, fall, drift) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pos.set([(rand() - 0.5) * 56, rand() * 22, (rand() - 0.5) * 56], i * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: true, opacity, depthWrite: false, map: glowMap, blending: THREE.AdditiveBlending })));
    return (dt, t) => {
      for (let i = 0; i < count; i++) {
        pos[i * 3 + 1] -= fall * dt;
        pos[i * 3] += Math.sin(t + i) * drift * dt;
        if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = 22;
      }
      geo.attributes.position.needsUpdate = true;
    };
  }
  const weather = calm ? [] : [particles(700, 0x9fb8ff, 0.16, 0.5, 16, 0), particles(170, 0xffb6d5, 0.42, 0.85, 1.1, 1.2)];

  // ---- clicking ----
  let down;
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    const hit = ray.intersectObjects(pickable, true).find(h => h.object.userData.agentId);
    if (hit) onPick(hit.object.userData.agentId);
  });

  // ---- post-processing ----
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.42, 0.45, 0.85);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const tilt = new ShaderPass(TiltShift);
  composer.addPass(tilt);

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setPixelRatio(ratio);
    composer.setSize(innerWidth, innerHeight);
    tilt.uniforms.px.value.set(1 / innerWidth, 1 / innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 1 ? 58 : camera.aspect < 1.5 ? 36 : 28;
    // Centre the city in the space between the two side panels.
    if (innerWidth > 820) camera.setViewOffset(innerWidth, innerHeight, -5, -10, innerWidth, innerHeight);
    else camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.14, innerWidth, innerHeight);
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  const timer = new THREE.Timer();
  const v = new THREE.Vector3();
  renderer.setAnimationLoop(now => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.1), t = timer.getElapsed();
    controls.update();
    for (const step of weather) step(dt, t);
    if (!calm) {
      for (const [i, ring] of spinners.entries()) ring.rotation.z += dt * (i ? -0.5 : 0.7);
      for (const [i, s] of lanternGlow.entries()) s.material.opacity = 0.45 + Math.sin(t * 2.3 + i) * 0.08;
    }
    train.forEach((car, i) => {
      const a = (calm ? 1.2 : t * 0.14) - i * 0.1;
      car.position.set(Math.cos(a) * 31, 3.3, Math.sin(a) * 31);
      car.rotation.y = -a;
    });
    for (const p of places.values()) {
      const goal = p.state === 'meeting' ? p.meet : p.home;
      v.set(goal.x - p.person.position.x, 0, goal.z - p.person.position.z);
      const dist = v.length(), walking = dist > 0.08;
      if (walking) p.person.position.addScaledVector(v.normalize(), Math.min(dist, dt * 8));
      p.person.position.y = goal.y;
      const frame = !calm && walking ? 1 + (Math.floor(t * 8) % 2) : 0;
      if (p.sprite.material.map !== p.frames[frame]) p.sprite.material.map = p.frames[frame];
      p.sprite.position.y = calm ? 0 : p.state === 'working' ? Math.abs(Math.sin(t * 6 + p.phase)) * 0.35 : Math.sin(t * 2 + p.phase) * 0.04;
      const flare = p.state === 'working' ? 1.7 + (calm ? 0 : Math.sin(t * 5) * 0.35) : 0.9;
      for (const wall of p.walls) {
        wall.emissiveIntensity = flare;
        wall.emissive.set(p.state === 'error' ? 0xff3344 : 0xffffff);
      }
      v.copy(p.top).project(camera);
      p.label.style.display = v.z < 1 ? '' : 'none';
      p.label.style.left = `${(v.x + 1) / 2 * innerWidth}px`;
      p.label.style.top = `${(1 - v.y) / 2 * innerHeight}px`;
    }
    composer.render();
  });

  return {
    update(status, waiting) {
      for (const [id, p] of places) {
        p.state = status[id]?.state ?? 'idle';
        const note = { working: 'working…', meeting: 'standup', error: 'problem' }[p.state];
        p.label.replaceChildren(document.createTextNode(note ? `${p.a.name}, ${note}` : p.a.name));
        if (waiting[id]) {
          const b = document.createElement('span');
          b.className = 'badge';
          b.textContent = waiting[id];
          p.label.append(b);
        }
      }
    },
  };
}
