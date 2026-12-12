// An industrial night city: steel decks, reactor chimneys, rain and green energy, with a glowing double helix
// reactor at the centre. Each agent works in a warm little room at the foot of their tower and walks out
// to the helix for the standup.
import * as THREE from 'three';
import { OrbitControls } from '/vendor/OrbitControls.js';
import { EffectComposer } from '/vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from '/vendor/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from '/vendor/jsm/postprocessing/OutputPass.js';
import { Reflector } from '/vendor/jsm/objects/Reflector.js';
import { windowsTexture, signTexture, glowTexture, skyTexture, plateTexture, billboardTexture, smokeTexture, woodTexture, seeded } from '/textures.js';
import { icon } from '/icons.js';

// kanji sign and neon colour for each tower
const PLACES = {
  atlas: ['本社', '#ffd36b'], nova: ['新事業', '#bf5af2'], forge: ['工房', '#ff7a45'], scout: ['探偵社', '#4fe3ff'], quill: ['映像', '#b58cff'],
  maple: ['商店', '#ffb35c'], echo: ['放送局', '#ff4fa3'], ledger: ['会計', '#7dffb0'], hana: ['画室', '#8fb8ff'],
};

// Film look: gentle vignette, grain and a hint of lens fringing. Applied after tone mapping.
const Grade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, px: { value: new THREE.Vector2(1 / 1000, 1 / 800) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform vec2 px; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      float edge = dot(d, d);
      vec2 off = d * edge * px * 14.0;
      vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      c = mix(c, c * vec3(0.94, 1.0, 1.06), 0.6);
      c *= 1.0 - smoothstep(0.18, 0.62, edge * 1.6) * 0.55;
      c += (hash(vUv * 900.0 + time) - 0.5) * 0.035;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export function createCity(canvas, labelLayer, agents, onPick) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const ratio = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rand = seeded(2077);
  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.FogExp2(0x080c0b, 0.0085);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 600);
  camera.position.set(22, 56, 56); // wide: the agents' district in the pit, the lit upper deck all around
  const camParam = new URLSearchParams(location.search).get('cam')?.split(',').map(Number);
  if (camParam?.length === 3 && camParam.every(Number.isFinite)) camera.position.set(...camParam);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 11, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minPolarAngle = 0.55;
  controls.maxPolarAngle = 1.32;
  controls.minDistance = 16;
  controls.maxDistance = camParam ? 400 : 80;
  controls.autoRotate = !calm;
  controls.autoRotateSpeed = 0.18;
  let idleSince = performance.now();
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  controls.addEventListener('end', () => { idleSince = performance.now(); });

  // ---- reflections for glass: a tiny neon room baked into an environment map ----
  {
    const pm = new THREE.PMREMGenerator(renderer);
    const room = new THREE.Scene();
    room.background = new THREE.Color(0x05060c);
    const panel = (color, x, y, z, w, h) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
    };
    panel('#3dff9a', -8, 2, 0, 4, 10); panel('#ffb15c', 8, 1, 3, 4, 10); panel('#2fd6a0', 0, 3, -8, 10, 3);
    panel('#ff7a3d', 3, -1, 8, 6, 2); panel('#1f3a30', 0, 9, 0, 20, 20);
    scene.environment = pm.fromScene(room, 0.04).texture;
    scene.environmentIntensity = 0.55;
    pm.dispose();
  }

  scene.add(new THREE.HemisphereLight(0x6f9a86, 0x140e08, 0.55));
  const moon = new THREE.DirectionalLight(0xb8d8c8, 0.8);
  moon.position.set(-30, 60, 20);
  moon.castShadow = true;
  Object.assign(moon.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 160 });
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.bias = -0.0004;
  scene.add(moon);

  // ---- helpers ----
  const mats = new Map();
  const mat = (color, rough = 0.75, metal = 0.1) => {
    const key = `${color}|${rough}|${metal}`;
    return mats.get(key) ?? mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })).get(key);
  };
  const neon = (color, power = 2) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), fog: true });
  const cube = new THREE.BoxGeometry(1, 1, 1);
  function box(w, h, d, material, x, y, z, parent = scene, shadow = true) {
    const m = new THREE.Mesh(cube, typeof material === 'object' ? material : mat(material));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = shadow;
    parent.add(m);
    return m;
  }
  const glowMap = glowTexture();
  function glow(color, size, x, y, z, parent = scene, opacity = 0.6) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.set(size, size, 1);
    s.position.set(x, y, z);
    parent.add(s);
    return s;
  }
  function sign(text, color, height, x, y, z, parent, vertical = false) {
    const { texture, ratio: r } = signTexture(text, color, vertical);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(height * r, height), new THREE.MeshBasicMaterial({ map: texture, transparent: true, color: 0xdddddd }));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  // A glass tower: dark curtain wall that reflects the neon, lit windows on top, roof left plain.
  function tower(w, h, d, seed, parent, y = 0, lit = 0.42, tint = 0x1a2030) {
    const map = windowsTexture(Math.max(3, Math.round(w * 3)), Math.max(3, Math.round(h * 2.2)), seed, lit);
    const wall = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.18, metalness: 0.85, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.75 });
    const roof = mat(0x15171f, 0.8, 0.3);
    const m = new THREE.Mesh(cube, [wall, wall, roof, roof, wall, wall]);
    m.scale.set(w, h, d);
    m.position.set(0, y + h / 2, 0);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return wall;
  }
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---- ground: a mirror under translucent wet asphalt, so puddles reflect the neon ----
  const mirror = new Reflector(new THREE.CircleGeometry(70, 64), { textureWidth: 1024, textureHeight: 1024, color: 0x58635c });
  mirror.rotation.x = -Math.PI / 2;
  scene.add(mirror);
  const street = plateTexture();
  street.repeat.set(9, 9);
  const asphalt = new THREE.Mesh(new THREE.CircleGeometry(70, 64), new THREE.MeshStandardMaterial({ map: street, transparent: true, opacity: 0.9, roughness: 0.4, metalness: 0.55, depthWrite: false }));
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.position.y = 0.02;
  asphalt.receiveShadow = true;
  scene.add(asphalt);

  // ring road markings and kerbs
  const ringLine = (r, color, power, width = 0.12) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(r - width / 2, r + width / 2, 128), neon(color, power));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.04; scene.add(m); return m;
  };
  ringLine(7.6, '#3dff9a', 0.5, 0.08);
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2;
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 1.1), neon('#ffb15c', 0.45));
    dash.rotation.set(-Math.PI / 2, 0, -a);
    dash.position.set(Math.cos(a) * 10.4, 0.04, Math.sin(a) * 10.4);
    scene.add(dash);
  }
  const kerb = new THREE.Mesh(new THREE.RingGeometry(12.8, 13.4, 128), mat(0x262a36, 0.6, 0.2));
  kerb.rotation.x = -Math.PI / 2; kerb.position.y = 0.05; kerb.receiveShadow = true; scene.add(kerb);

  // ---- the plaza and the double helix ----
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.6, 0.25, 96), new THREE.MeshStandardMaterial({ color: 0x10131c, roughness: 0.25, metalness: 0.7 }));
  plaza.position.y = 0.12; plaza.receiveShadow = true; scene.add(plaza);
  const podium = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3, 0.6, 64), new THREE.MeshStandardMaterial({ color: 0x0c0e15, roughness: 0.15, metalness: 0.9 }));
  podium.position.y = 0.55; scene.add(podium);
  const podiumRing = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.05, 8, 96), neon('#3dff9a', 2.4));
  podiumRing.rotation.x = Math.PI / 2; podiumRing.position.y = 0.86; scene.add(podiumRing);
  const plazaRing = new THREE.Mesh(new THREE.TorusGeometry(7.45, 0.04, 8, 128), neon('#ffb15c', 1.4));
  plazaRing.rotation.x = Math.PI / 2; plazaRing.position.y = 0.26; scene.add(plazaRing);

  const helix = new THREE.Group();
  helix.position.y = 1.2;
  scene.add(helix);
  const HELIX_H = 24, TURNS = 3.2, NODES = 70, R = 1.7;
  const nodeGeo = new THREE.SphereGeometry(0.16, 16, 12);
  const strandA = new THREE.InstancedMesh(nodeGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color('#3dff9a').multiplyScalar(1.5) }), NODES);
  const strandB = new THREE.InstancedMesh(nodeGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color('#c8fff0').multiplyScalar(1.3) }), NODES);
  const rungGeo = new THREE.CylinderGeometry(0.045, 0.045, 1, 8);
  rungGeo.rotateZ(Math.PI / 2);
  const rungs = new THREE.InstancedMesh(rungGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }), NODES);
  const tmp = new THREE.Object3D(), color = new THREE.Color();
  const backbone = [[], []];
  for (let i = 0; i < NODES; i++) {
    const t = i / (NODES - 1), a = t * TURNS * Math.PI * 2, y = t * HELIX_H;
    const pa = v3(Math.cos(a) * R, y, Math.sin(a) * R), pb = v3(Math.cos(a + Math.PI) * R, y, Math.sin(a + Math.PI) * R);
    backbone[0].push(pa); backbone[1].push(pb);
    tmp.position.copy(pa); tmp.scale.setScalar(1); tmp.updateMatrix(); strandA.setMatrixAt(i, tmp.matrix);
    tmp.position.copy(pb); tmp.updateMatrix(); strandB.setMatrixAt(i, tmp.matrix);
    tmp.position.set(0, y, 0); tmp.rotation.set(0, -a, 0); tmp.scale.set(R * 2, 1, 1); tmp.updateMatrix(); rungs.setMatrixAt(i, tmp.matrix);
    tmp.rotation.set(0, 0, 0);
    rungs.setColorAt(i, color.set(0x1c2233));
  }
  helix.add(strandA, strandB, rungs);
  for (const [k, pts] of backbone.entries()) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 0.07, 8), neon(k ? '#c8fff0' : '#3dff9a', 0.9));
    helix.add(tube);
  }
  const RUNG_COLORS = ['#3dff9a', '#9dffd8', '#ffd36b', '#5ee7ff', '#7dff5a'].map(c => new THREE.Color(c).multiplyScalar(1.8));
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, HELIX_H + 4, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#9fffd0').multiplyScalar(0.9), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  core.position.y = HELIX_H / 2; helix.add(core);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.2, HELIX_H + 30, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x2dff8a, transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.y = (HELIX_H + 30) / 2 - 1; scene.add(beam);
  const helixLight = new THREE.PointLight(0x4dff9e, 120, 34, 1.6);
  helixLight.position.set(0, 7, 0); scene.add(helixLight);
  const helixLight2 = new THREE.PointLight(0x9dffd8, 60, 26, 1.8);
  helixLight2.position.set(0, 17, 0); scene.add(helixLight2);
  glow(0x6dffb0, 9, 0, 1.4, 0, scene, 0.3);
  // motes drifting up the helix
  const moteCount = 160, motePos = new Float32Array(moteCount * 3), moteSeed = [];
  for (let i = 0; i < moteCount; i++) { moteSeed.push([rand() * Math.PI * 2, 0.4 + rand() * 2.8, rand() * HELIX_H]); }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  scene.add(new THREE.Points(moteGeo, new THREE.PointsMaterial({ color: 0xbfffe0, size: 0.22, map: glowMap, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })));
  let rungsLit = -1;
  function lightRungs(done, busy) {
    const n = Math.min(NODES, Math.max(6, done * 2));
    if (n === rungsLit && !busy) return;
    rungsLit = n;
    for (let i = 0; i < NODES; i++) rungs.setColorAt(i, i < n ? RUNG_COLORS[i % RUNG_COLORS.length] : color.set(0x1c2233));
    rungs.instanceColor.needsUpdate = true;
  }

  // ---- energy conduits from the reactor to every building ----
  const conduits = [];
  for (let k = 0; k < Math.min(agents.length, 10); k++) {
    const a = k / Math.min(agents.length, 10) * Math.PI * 2 + Math.PI / 2;
    const from = v3(Math.cos(a) * 3.1, 0.3, Math.sin(a) * 3.1), to = v3(Math.cos(a) * 15.8, 0.3, Math.sin(a) * 15.8);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 8, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0x1a221e, metalness: 0.8, roughness: 0.35, emissive: 0x2dff8a, emissiveIntensity: 0.6 }));
    scene.add(tube);
    conduits.push({ mat: tube.material, k });
  }

  // ---- benches and planters around the plaza ----
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * Math.PI * 2;
    const g = new THREE.Group();
    g.position.set(Math.cos(a) * 5.6, 0.25, Math.sin(a) * 5.6);
    g.rotation.y = -a;
    box(0.5, 0.45, 1.8, mat(0x1b1e27, 0.5, 0.6), 0, 0.22, 0, g);
    box(0.52, 0.04, 1.82, neon('#3dff9a', 0.8), 0, 0.02, 0, g, false);
    scene.add(g);
  }

  // ---- street lights: slim poles with cool LED heads ----
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2 + 0.1;
    const x = Math.cos(a) * 13.1, z = Math.sin(a) * 13.1;
    box(0.1, 5, 0.1, mat(0x2a2d36, 0.4, 0.8), x, 2.5, z);
    const arm = box(1.4, 0.08, 0.12, mat(0x2a2d36, 0.4, 0.8), x - Math.cos(a) * 0.65, 5, z - Math.sin(a) * 0.65);
    arm.rotation.y = -a;
    box(0.5, 0.06, 0.22, neon('#ffb867', 2), x - Math.cos(a) * 1.25, 4.95, z - Math.sin(a) * 1.25, scene, false).rotation.y = -a;
    glow(0xffb15c, 2.6, x - Math.cos(a) * 1.25, 4.85, z - Math.sin(a) * 1.25, scene, 0.45);
  }

  // ---- the upper deck: a raised steel ring on giant pillars, the agents' district sits in the open pit below ----
  const PLATE_IN = 28.5, PLATE_OUT = 66, PLATE_Y = 18, PLATE_T = 2.6;
  {
    const shape = new THREE.Shape().absarc(0, 0, PLATE_OUT, 0, Math.PI * 2, false);
    shape.holes.push(new THREE.Path().absarc(0, 0, PLATE_IN, 0, Math.PI * 2, true));
    const deckTex = plateTexture();
    deckTex.wrapS = deckTex.wrapT = THREE.RepeatWrapping;
    deckTex.repeat.set(1 / 9, 1 / 9);
    const top = new THREE.MeshStandardMaterial({ map: deckTex, color: 0x9aa39c, roughness: 0.5, metalness: 0.7 });
    const side = new THREE.MeshStandardMaterial({ color: 0x2a2f2c, roughness: 0.6, metalness: 0.8 });
    const deck = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: PLATE_T, bevelEnabled: false, curveSegments: 96 }), [top, side]);
    deck.rotation.x = -Math.PI / 2;
    deck.position.y = PLATE_Y - PLATE_T;
    deck.receiveShadow = true;
    scene.add(deck);
    // a lip of girders along the inner edge, a green safety line on top and warm work lamps underneath
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(PLATE_IN + 0.1, PLATE_IN + 0.1, 1.6, 96, 1, true), mat(0x1d211f, 0.5, 0.85));
    lip.material.side = THREE.DoubleSide;
    lip.position.y = PLATE_Y - PLATE_T - 0.8; scene.add(lip);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(PLATE_IN + 0.15, 0.08, 6, 160), neon('#3dff9a', 1.6));
    edge.rotation.x = Math.PI / 2; edge.position.y = PLATE_Y + 0.05; scene.add(edge);
    for (let i = 0; i < 40; i++) {
      const a = i / 40 * Math.PI * 2, r = PLATE_IN + 1.2;
      box(0.9, 0.12, 0.5, neon('#ffb35c', 2.2), Math.cos(a) * r, PLATE_Y - PLATE_T - 0.06, Math.sin(a) * r, scene, false).rotation.y = -a;
      if (i % 2 === 0) glow(0xffa64a, 6, Math.cos(a) * (r - 0.6), PLATE_Y - PLATE_T - 1, Math.sin(a) * (r - 0.6), scene, 0.5);
    }
    // the deck is a city of its own: ring roads, radial highways and thousands of small lights
    for (const [r, c, p] of [[PLATE_IN + 6, '#ffb35c', 1.4], [PLATE_IN + 17, '#ffb35c', 1.2], [PLATE_IN + 29, '#3dff9a', 1.1]]) {
      const road = new THREE.Mesh(new THREE.RingGeometry(r - 0.5, r + 0.5, 160), mat(0x121514, 0.4, 0.6));
      road.rotation.x = -Math.PI / 2; road.position.y = PLATE_Y + 0.03; scene.add(road);
      for (const side of [-0.45, 0.45]) {
        const line = new THREE.Mesh(new THREE.RingGeometry(r + side - 0.05, r + side + 0.05, 160), neon(c, p));
        line.rotation.x = -Math.PI / 2; line.position.y = PLATE_Y + 0.05; scene.add(line);
      }
    }
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2 + Math.PI / 8, len = PLATE_OUT - PLATE_IN, mid = (PLATE_OUT + PLATE_IN) / 2;
      const hw = box(len, 0.06, 1.4, mat(0x121514, 0.4, 0.6), Math.cos(a) * mid, PLATE_Y + 0.04, Math.sin(a) * mid, scene, false);
      hw.rotation.y = -a;
      for (const side of [-0.6, 0.6]) {
        const l = box(len, 0.05, 0.07, neon('#ffcf8a', 1.5), Math.cos(a) * mid - Math.sin(a) * side, PLATE_Y + 0.08, Math.sin(a) * mid + Math.cos(a) * side, scene, false);
        l.rotation.y = -a;
      }
    }
    const DOTS = 1400;
    const dots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), new THREE.MeshBasicMaterial({ color: 0xffffff }), DOTS);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    const DOT_COLORS = ['#ffcf8a', '#ffcf8a', '#ffb35c', '#fff4dc', '#3dff9a', '#9effd0'];
    for (let i = 0; i < DOTS; i++) {
      const a = rand() * Math.PI * 2, r = PLATE_IN + 2 + rand() * (PLATE_OUT - PLATE_IN - 3);
      m4.makeTranslation(Math.cos(a) * r, PLATE_Y + 0.2 + rand() * 0.6, Math.sin(a) * r);
      dots.setMatrixAt(i, m4);
      dots.setColorAt(i, col.set(DOT_COLORS[i % DOT_COLORS.length]).multiplyScalar(1.2 + rand()));
    }
    scene.add(dots);

    // massive pillars with riveted bands and a lamp halfway up
    const pillarGeo = new THREE.CylinderGeometry(1.5, 2.1, PLATE_Y - PLATE_T, 16);
    const pillarMat = mat(0x272b29, 0.55, 0.8), bandMat = mat(0x4a3424, 0.8, 0.5);
    for (const [r, n, off] of [[PLATE_IN + 3, 14, 0.11], [PLATE_IN + 15, 18, 0.05]]) {
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + off;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const p = new THREE.Mesh(pillarGeo, pillarMat);
        p.position.set(x, (PLATE_Y - PLATE_T) / 2, z); p.castShadow = true; scene.add(p);
        for (const y of [3, 9]) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(1.95 - y * 0.02, 0.12, 6, 20), bandMat);
          band.rotation.x = Math.PI / 2; band.position.set(x, y, z); scene.add(band);
        }
        if (r < PLATE_IN + 5) box(0.25, 0.6, 0.25, neon('#ffb35c', 2), x - Math.cos(a) * 1.8, 7, z - Math.sin(a) * 1.8, scene, false);
      }
    }
    // diagonal braces from the inner pillars up to the deck
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2 + 0.11;
      const from = v3(Math.cos(a) * (PLATE_IN + 3), 4, Math.sin(a) * (PLATE_IN + 3));
      const to = v3(Math.cos(a + 0.12) * (PLATE_IN + 1), PLATE_Y - PLATE_T, Math.sin(a + 0.12) * (PLATE_IN + 1));
      const len = from.distanceTo(to);
      const brace = new THREE.Mesh(cube, mat(0x2d322f, 0.5, 0.8));
      brace.scale.set(0.4, 0.4, len);
      brace.position.copy(from).lerp(to, 0.5);
      brace.lookAt(to);
      scene.add(brace);
    }
  }

  // ---- the megacity on the upper deck and beyond ----
  const holos = [];
  for (let i = 0; i < 130; i++) {
    const a = rand() * Math.PI * 2, r0 = PLATE_IN + 9 + rand() * 60, r = r0 > PLATE_OUT - 3 ? r0 + 10 : r0; // keep the orbit clear
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const onDeck = r < PLATE_OUT - 3;
    const h = onDeck ? 3 + rand() * rand() * 13 : PLATE_Y + 14 + rand() * 50, w = 4 + rand() * 7, d = 4 + rand() * 7;
    const g = new THREE.Group();
    g.position.set(x, onDeck ? PLATE_Y : 0, z);
    g.rotation.y = rand() * Math.PI;
    scene.add(g);
    tower(w, h, d, 300 + i, g, 0, 0.3 + rand() * 0.25, [0x171d1a, 0x1d1b17, 0x141a19][i % 3]);
    if (rand() < 0.5) { box(w * 0.6, h * 0.18, d * 0.6, mat(0x14161e, 0.3, 0.8), 0, h + h * 0.09, 0, g); }
    if (rand() < 0.6) {
      box(0.08, 4 + rand() * 6, 0.08, mat(0x30333c, 0.4, 0.8), w * 0.2, h + 3, 0, g);
      const beacon = box(0.3, 0.3, 0.3, neon('#ff2b3a', 3), w * 0.2, h + 7, 0, g, false);
      holos.push({ blink: beacon, phase: rand() * 6 });
    }
    if (rand() < 0.35) {
      const c = ['#3dff9a', '#3dff9a', '#ffb35c', '#ff5a3d'][Math.floor(rand() * 4)];
      box(w + 0.06, 0.18, d + 0.06, neon(c, 1.4), 0, h * (0.3 + rand() * 0.6), 0, g, false);
    }
  }

  // ---- reactor chimneys on the horizon, breathing green light ----
  const smokers = [];
  const reactorGlow = [];
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * Math.PI * 2 + 0.2, r = 58 + (k % 2) * 8;
    const g = new THREE.Group();
    g.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    scene.add(g);
    const h = 42 + (k % 3) * 8;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.6, h, 24), mat(0x262b28, 0.55, 0.8));
    body.position.y = h / 2; body.castShadow = true; g.add(body);
    for (let b = 1; b < 6; b++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(3.6 - b * 0.2 + 0.05, 0.14, 6, 32), mat(0x5a3a26, 0.8, 0.5));
      band.rotation.x = Math.PI / 2; band.position.y = b * h / 6; g.add(band);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.16, 8, 48), neon('#3dff9a', 2.4));
    ring.rotation.x = Math.PI / 2; ring.position.y = h; g.add(ring);
    reactorGlow.push(glow(0x3dff9a, 16, 0, h + 1, 0, g, 0.35), ring);
    for (const s of [-1, 1]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, h * 0.7, 12), mat(0x3a3f3c, 0.5, 0.8));
      pipe.position.set(s * 4.2, h * 0.35, 0); g.add(pipe);
    }
    smokers.push(v3(g.position.x, h + 1.5, g.position.z));
  }

  // ---- billboards and holograms ----
  const ADS = [['電力', 'AGENT CITY POWER', '#0f8a4a', '#073b2a'], ['VENTURE', 'build · test · grow', '#c26a12', '#5a2408'], ['未来', 'night shift', '#16a37a', '#0a3a4a'], ['AGENTS', 'always on', '#2fe0a0', '#0a5a3b'], ['工業', 'ship it', '#b8531c', '#3a1a0a']];
  const holoMat = map => new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, time: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D map; uniform float time; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(map, vUv).rgb;
        float scan = 0.82 + 0.18 * sin(vUv.y * 420.0 + time * 6.0);
        float flick = 0.92 + 0.08 * sin(time * 23.0) * step(0.97, fract(time * 0.31));
        gl_FragColor = vec4(c * scan * flick * 1.25, 0.88);
      }`,
  });
  const boards = [];
  function billboard(i, w, x, y, z, rotY) {
    const [t, s, a, b] = ADS[i % ADS.length];
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.5625), holoMat(billboardTexture(50 + i, t, s, a, b)));
    m.position.set(x, y, z); m.rotation.y = rotY;
    scene.add(m);
    boards.push(m);
  }
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + 0.3, r = 40 + (i % 3) * 6;
    billboard(i, 9 + (i % 3) * 3, Math.cos(a) * r, PLATE_Y + 7 + (i % 4) * 6, Math.sin(a) * r, -a - Math.PI / 2);
  }

  // ---- elevated monorail ----
  const RAIL_R = 25.5, RAIL_Y = 11;
  const rail = new THREE.Mesh(new THREE.TorusGeometry(RAIL_R, 0.35, 8, 200), mat(0x23262f, 0.4, 0.8));
  rail.rotation.x = Math.PI / 2; rail.position.y = RAIL_Y; rail.castShadow = true; scene.add(rail);
  const railGlow = new THREE.Mesh(new THREE.TorusGeometry(RAIL_R, 0.05, 6, 200), neon('#3dff9a', 1.2));
  railGlow.rotation.x = Math.PI / 2; railGlow.position.y = RAIL_Y - 0.36; scene.add(railGlow);
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2;
    box(0.6, RAIL_Y, 0.6, mat(0x1d2028, 0.5, 0.6), Math.cos(a) * RAIL_R, RAIL_Y / 2, Math.sin(a) * RAIL_R);
  }
  const train = [0, 1, 2, 3, 4].map(i => {
    const car = new THREE.Group();
    box(1.5, 1.3, 3.6, mat(0x8a9290, 0.35, 0.8), 0, 0, 0, car);
    box(1.54, 0.4, 3.1, neon('#ffd9a0', 1.3), 0, 0.15, 0, car, false);
    box(1.56, 0.05, 3.62, neon('#3dff9a', 1.6), 0, -0.5, 0, car, false);
    if (!i) glow(0xffe3c0, 4, 0, 0, 2, car, 0.7);
    scene.add(car);
    return car;
  });

  // ---- people: grown-up proportions, dark clothes with a coloured light strip ----
  const skin = [0xe2b896, 0xc89a78, 0x9c6b4e, 0xf1d0b5];
  const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 10);
  const GEO = { leg: capsule(0.09, 0.62), arm: capsule(0.065, 0.5), torso: capsule(0.2, 0.42), head: new THREE.SphereGeometry(0.13, 20, 16), hair: new THREE.SphereGeometry(0.138, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.55) };
  function person(accent, look = {}) {
    const g = new THREE.Group();
    const coat = new THREE.MeshStandardMaterial({ color: look.coat ?? 0x1a1d26, roughness: 0.65, metalness: 0.15 });
    const pants = mat(look.pants ?? 0x121319, 0.8, 0.05);
    const strip = neon(accent, 1.8);
    const hips = new THREE.Group(); hips.position.y = 0.92; g.add(hips);
    const legs = [-0.1, 0.1].map(x => {
      const pivot = new THREE.Group(); pivot.position.set(x, 0, 0); hips.add(pivot);
      const leg = new THREE.Mesh(GEO.leg, pants); leg.position.y = -0.42; leg.castShadow = true; pivot.add(leg);
      const shoe = new THREE.Mesh(cube, mat(0x0b0b0e, 0.4, 0.2)); shoe.scale.set(0.13, 0.08, 0.26); shoe.position.set(0, -0.84, 0.04); pivot.add(shoe);
      return pivot;
    });
    const torso = new THREE.Mesh(GEO.torso, coat); torso.position.y = 1.32; torso.scale.set(1, 1, 0.72); torso.castShadow = true; g.add(torso);
    const coatTail = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.42, 14, 1, true), coat); coatTail.position.y = 0.98; coatTail.scale.z = 0.75; g.add(coatTail);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 6, 24), strip); band.rotation.x = Math.PI / 2; band.position.y = 1.18; band.scale.y = 0.72; g.add(band);
    const zip = box(0.012, 0.42, 0.01, strip, 0, 1.36, 0.148, g, false);
    zip.castShadow = false;
    const arms = [-0.27, 0.27].map(x => {
      const pivot = new THREE.Group(); pivot.position.set(x, 1.56, 0); g.add(pivot);
      const arm = new THREE.Mesh(GEO.arm, coat); arm.position.y = -0.3; arm.castShadow = true; pivot.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mat(look.skin ?? skin[0], 0.6)); hand.position.y = -0.62; pivot.add(hand);
      return pivot;
    });
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), mat(look.skin ?? skin[0], 0.6)); neck.position.y = 1.64; g.add(neck);
    const head = new THREE.Mesh(GEO.head, mat(look.skin ?? skin[0], 0.55)); head.position.y = 1.8; head.scale.set(0.92, 1.08, 1); head.castShadow = true; g.add(head);
    const hair = new THREE.Mesh(GEO.hair, mat(look.hair ?? 0x14110f, 0.7)); hair.position.y = 1.815; hair.rotation.x = -0.25; hair.scale.set(0.95, 1.1, 1.05); g.add(hair);
    if (look.longHair) { // straight hair falling past the shoulders
      const hm = mat(look.hair, 0.55, 0.1);
      box(0.3, 0.62, 0.09, hm, 0, 1.55, -0.12, g, false);
      for (const x of [-0.135, 0.135]) box(0.05, 0.42, 0.1, hm, x, 1.66, -0.02, g, false);
    }
    if (look.visor) { const visor = box(0.2, 0.035, 0.04, neon(accent, 2.2), 0, 1.81, 0.115, g, false); visor.castShadow = false; }
    if (look.hood) { const hood = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), coat); hood.position.y = 1.79; hood.rotation.x = -0.35; g.add(hood); }
    if (look.umbrella) {
      const u = new THREE.Group(); u.position.set(0.25, 0, 0); g.add(u);
      box(0.02, 1.25, 0.02, neon(accent, 2.6), 0, 1.75, 0, u, false);
      const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.3, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xb8c4d8, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false }));
      canopy.position.y = 2.42; u.add(canopy);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.012, 6, 32), neon(accent, 2.2)); rim.rotation.x = Math.PI / 2; rim.position.y = 2.27; u.add(rim);
    }
    return { group: g, legs, arms };
  }
  function animateWalk(p, t, speed, walking) {
    const s = walking ? Math.sin(t * speed) * 0.55 : 0;
    p.legs[0].rotation.x = s; p.legs[1].rotation.x = -s;
    p.arms[0].rotation.x = -s * 0.8; p.arms[1].rotation.x = s * 0.8;
    p.group.children[0].position.y = 0.92 + (walking ? Math.abs(Math.cos(t * speed)) * 0.03 : 0);
  }

  // pedestrians walking the ring road, some under glowing umbrellas
  const crowd = [];
  const CROWD_COLORS = ['#3dff9a', '#ffb15c', '#ffd36b', '#7dffb0', '#ff5a3d', '#ffffff'];
  for (let i = 0; i < (calm ? 10 : 26); i++) {
    const accent = CROWD_COLORS[i % CROWD_COLORS.length];
    const p = person(accent, { skin: skin[i % 4], coat: [0x15171e, 0x22252e, 0x2a2230, 0x1d2430][i % 4], hair: [0x14110f, 0x2d1d14, 0xb8b2a8][i % 3], umbrella: rand() < 0.45, hood: rand() < 0.3, visor: rand() < 0.2 });
    const lane = rand() < 0.5 ? 12.3 : 13.95;
    crowd.push({ p, a: rand() * Math.PI * 2, r: lane + (rand() - 0.5) * 0.4, speed: (rand() < 0.5 ? 1 : -1) * (0.035 + rand() * 0.03) });
    p.group.scale.setScalar(0.95 + rand() * 0.12);
    scene.add(p.group);
  }

  // ---- a cozy room: warm wood, a desk with a glowing screen, books, plants, string lights ----
  const wood = woodTexture();
  wood.repeat.set(2, 2);
  const BOOKS = [0xb5523b, 0x3f6e8c, 0xd6a84f, 0x5b7f4a, 0x8a5a9c, 0xe3d6b8, 0x2f4a5a];
  function room(g, W, D, hue, i, floorY) {
    const inner = new THREE.Group();
    inner.position.y = floorY;
    g.add(inner);
    const w = W - 0.5, d = D - 0.5, h = 3.6;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.6 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.01; floor.receiveShadow = true; inner.add(floor);
    const wall = new THREE.MeshStandardMaterial({ color: [0xe9dcc4, 0xdfe6da, 0xeed8cf, 0xe2dccb][i % 4], roughness: 0.9 });
    for (const sx of [-1, 1]) box(0.12, h, d, wall, sx * w / 2, h / 2, 0, inner);
    box(w, 0.12, d, mat(0x2a2622, 0.8), 0, h, 0, inner);
    // rug, desk, chair, screen
    const rug = new THREE.Mesh(new THREE.CircleGeometry(1.1, 32), new THREE.MeshStandardMaterial({ color: new THREE.Color(hue).lerp(new THREE.Color(0x3a2a22), 0.55), roughness: 1 }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(-w / 2 + 1.5, 0.02, 0); inner.add(rug);
    const dx = -w / 2 + 0.55;
    box(0.75, 0.06, 1.5, mat(0x7a5236, 0.55), dx, 0.98, 0, inner);
    for (const [lx, lz] of [[-0.3, -0.65], [0.3, -0.65], [-0.3, 0.65], [0.3, 0.65]]) box(0.05, 0.96, 0.05, mat(0x4a3424, 0.6), dx + lx, 0.48, lz, inner);
    const screenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hue).multiplyScalar(0.6) });
    const monitor = box(0.04, 0.46, 0.78, screenMat, dx - 0.22, 1.35, 0, inner, false);
    box(0.05, 0.5, 0.82, mat(0x1a1a1c, 0.4, 0.4), dx - 0.25, 1.35, 0, inner);
    box(0.04, 0.2, 0.05, mat(0x1a1a1c, 0.4, 0.4), dx - 0.25, 1.1, 0, inner);
    box(0.2, 0.12, 0.12, mat(0xf3efe6, 0.5), dx + 0.15, 1.07, 0.55, inner); // mug
    const chairX = dx + 0.95;
    box(0.5, 0.08, 0.5, mat(0x3b2f2a, 0.7), chairX, 0.62, 0, inner);
    box(0.08, 0.6, 0.5, mat(0x3b2f2a, 0.7), chairX + 0.25, 0.95, 0, inner);
    box(0.06, 0.6, 0.06, mat(0x222222, 0.4, 0.6), chairX, 0.3, 0, inner);
    // desk lamp and the room's warm light
    box(0.03, 0.45, 0.03, mat(0x222222, 0.4, 0.6), dx + 0.1, 1.23, -0.6, inner);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.18, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd29a).multiplyScalar(1.6), side: THREE.DoubleSide }));
    shade.position.set(dx + 0.1, 1.5, -0.6); inner.add(shade);
    const lamp = new THREE.PointLight(0xffc27a, 12, 7, 1.5);
    lamp.position.set(0, 2.6, 0); inner.add(lamp);
    // bookshelf on the far wall
    const sx = w / 2 - 0.3;
    box(0.4, 2.4, 1.6, mat(0x5a3d2b, 0.7), sx, 1.2, -0.4, inner);
    for (let shelf = 0; shelf < 4; shelf++) {
      let z = -1.1;
      while (z < 0.25) {
        const bw = 0.08 + rand() * 0.08, bh = 0.3 + rand() * 0.18;
        box(0.3, bh, bw, mat(BOOKS[Math.floor(rand() * BOOKS.length)], 0.8), sx - 0.04, 0.3 + shelf * 0.58 + bh / 2, z + bw / 2, inner, false);
        z += bw + 0.01;
      }
    }
    // plants
    const leaf = new THREE.MeshStandardMaterial({ color: 0x4f8f4a, roughness: 0.8, flatShading: true });
    for (const [px, pz, k] of [[sx - 0.2, d / 2 - 0.5, 1], [-w / 2 + 0.4, -d / 2 + 0.45, 0.8]]) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * k, 0.14 * k, 0.35 * k, 14), mat(0xc96f4a, 0.7));
      pot.position.set(px, 0.18 * k, pz); inner.add(pot);
      for (let l = 0; l < 5; l++) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22 * k, 0), leaf);
        m.position.set(px + (rand() - 0.5) * 0.3, 0.45 * k + rand() * 0.45 * k, pz + (rand() - 0.5) * 0.3);
        inner.add(m);
      }
    }
    // string lights along the ceiling
    const bulb = new THREE.SphereGeometry(0.035, 8, 6), warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffcf8a).multiplyScalar(2.2) });
    for (let k = 0; k < 14; k++) {
      const t = k / 13, z = -d / 2 + 0.3 + t * (d - 0.6);
      const m = new THREE.Mesh(bulb, warm);
      m.position.set(w / 2 - 0.35 - Math.sin(t * Math.PI * 3) * 0.05, h - 0.18 - Math.sin(t * Math.PI) * 0.25, z);
      inner.add(m);
    }
    // a cat lives in some of the rooms
    if (i % 2 === 0) {
      const fur = mat([0xd98b45, 0x8d8d92, 0x2b2b2e, 0xf0e6d6][i % 4], 0.9);
      const cat = new THREE.Group();
      cat.position.set(sx - 0.1, 2.42, -0.4);
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.22, 4, 8), fur); body.rotation.x = Math.PI / 2; body.position.y = 0.1; cat.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), fur); head.position.set(0, 0.18, 0.2); cat.add(head);
      for (const e of [-0.05, 0.05]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.06, 6), fur); ear.position.set(e, 0.27, 0.2); cat.add(ear); }
      cat.rotation.y = -Math.PI / 2;
      inner.add(cat);
    }
    // glass on the front and back, with a door gap in the front
    const glass = new THREE.MeshStandardMaterial({ color: 0xa8d8c8, transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0.3, depthWrite: false });
    box(w, h, 0.04, glass, 0, h / 2, -d / 2, inner, false);
    box((w - 1.3) / 2, h, 0.04, glass, -(w + 1.3) / 4, h / 2, d / 2, inner, false);
    box((w - 1.3) / 2, h, 0.04, glass, (w + 1.3) / 4, h / 2, d / 2, inner, false);
    for (const z of [-d / 2, d / 2]) for (let k = 0; k <= 4; k++) box(0.06, h, 0.08, mat(0x30353a, 0.35, 0.85), -w / 2 + k * w / 4, h / 2, z, inner);
    inner.updateMatrixWorld(true);
    return { inner, screenMat, seat: new THREE.Vector3(chairX - 0.05, 0, 0), faceX: -1, door: new THREE.Vector3(0, 0, d / 2 + 1.2), back: new THREE.Vector3(0, 0, d / 2 - 0.6) };
  }

  // ---- agent buildings: an industrial block with a warm room at street level and a steel tower above ----
  const places = new Map();
  const pickable = [];
  const n = Math.min(agents.length, 10);
  const TOWER_R = 19.5;
  const steel = mat(0x2c3133, 0.45, 0.85), rust = mat(0x5a3a26, 0.85, 0.4), dark = mat(0x15191a, 0.6, 0.6);
  agents.slice(0, n).forEach((a, i) => {
    const ang = i / n * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(ang) * TOWER_R, z = Math.sin(ang) * TOWER_R;
    const [kanji, hue] = PLACES[a.id] ?? ['商会', a.color];
    const boss = i === 0;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.lookAt(0, 0, 0); // local +z faces the helix
    scene.add(g);

    const walls = [];
    const W = boss ? 7 : 6, D = boss ? 6.4 : 5.4;
    const H = boss ? 15 : 6.5 + ((i * 7) % 5) * 1.5; // below the upper deck, so its lamps and skyline show behind
    const base = 0.3, roomH = 3.6, deck = base + roomH + 0.25;
    box(W + 1.2, base, D + 1.2, dark, 0, base / 2, 0, g);
    // steel frame around the room
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.3, deck, 0.3, steel, sx * W / 2, deck / 2, sz * D / 2, g);
    box(W + 0.4, 0.3, D + 0.4, steel, 0, deck - 0.15, 0, g);
    box(W + 0.5, 0.06, 0.06, neon('#3dff9a', 1.0), 0, deck - 0.32, D / 2 + 0.22, g, false);
    const r = room(g, W, D, a.color, i, base);
    // tower above: steel and glass, riveted bands, pipes up the side, a rooftop stack
    walls.push(tower(W - 0.6, H * 0.62, D - 0.6, 11 + i * 3, g, deck, 0.4, 0x1a201d));
    walls.push(tower(W - 1.6, H * 0.38, D - 1.6, 12 + i * 3, g, deck + H * 0.62, 0.36, 0x1a201d));
    const top = deck + H;
    for (let k = 1; k < 4; k++) box(W - 0.5, 0.18, D - 0.5, rust, 0, deck + H * 0.62 * k / 4, 0, g);
    for (const s of [-1, 1]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, H * 0.62, 10), steel);
      pipe.position.set(s * (W - 0.6) / 2 + s * 0.18, deck + H * 0.31, -(D - 0.6) / 2 + 0.5); g.add(pipe);
    }
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, boss ? 5 : 2.6, 16), rust);
    stack.position.set(W * 0.18, top + (boss ? 2.5 : 1.3), -0.5); stack.castShadow = true; g.add(stack);
    box(0.9, 0.08, 0.9, neon('#3dff9a', 1.6), W * 0.18, top + (boss ? 5 : 2.6), -0.5, g, false);
    smokers.push(v3(0, 0, 0).set(W * 0.18, top + (boss ? 5.2 : 2.8), -0.5).applyMatrix4((g.updateMatrixWorld(true), g.matrixWorld)));
    const beacon = box(0.28, 0.28, 0.28, neon('#ff2b3a', 3), -W * 0.25, top + 0.4, 0.3, g, false);
    holos.push({ blink: beacon, phase: i });
    if (boss) {
      const crown = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.1, 8, 64), neon('#3dff9a', 2));
      crown.rotation.x = Math.PI / 2; crown.position.y = top + 1.2; g.add(crown);
    }
    // signs: one over the door, one tall on the corner
    sign(kanji, hue, 0.8, 0, deck + 0.55, D / 2 + 0.3, g);
    sign(kanji, hue, Math.min(H * 0.5, 8), (W - 0.6) / 2 + 0.55, deck + H * 0.35, D / 2 - 1.4, g, true).rotation.y = Math.PI / 2;
    glow(new THREE.Color(0xffc27a), 5, 0, 1.6, D / 2 + 0.6, g, 0.07);

    g.traverse(o => { o.userData.agentId = a.id; });
    pickable.push(g);

    // the agent lives in the room and walks out to the helix for standups
    const look = a.id === 'hana' ? { skin: skin[0], coat: 0x1c2233, pants: 0x14161f, hair: 0x0b0b10, longHair: true } : { skin: skin[i % 4], coat: [0x2a2f2c, 0x33302c, 0x262d33][i % 3], hair: [0x14110f, 0x3a2418, 0xc9c3b8, 0x2b2f3c][i % 4], visor: i % 3 === 1, hood: i % 4 === 2 };
    const pp = person(a.color, look);
    pp.group.traverse(o => { o.userData.agentId = a.id; });
    g.updateMatrixWorld(true);
    const toWorld = local => local.clone().setY(base).applyMatrix4(g.matrixWorld);
    const seat = toWorld(r.seat), door = toWorld(r.door), back = toWorld(r.back);
    const deskDir = new THREE.Vector3(r.faceX, 0, 0).transformDirection(g.matrixWorld);
    pp.group.position.copy(seat);
    pp.group.rotation.y = Math.atan2(deskDir.x, deskDir.z);
    scene.add(pp.group);
    pickable.push(pp.group);

    const meetAng = i / n * Math.PI * 2;
    const meet = v3(Math.cos(meetAng) * 4.2, 0.25, Math.sin(meetAng) * 4.2);

    const label = document.createElement('button');
    label.className = 'label';
    label.style.setProperty('--c', a.color);
    label.addEventListener('click', () => onPick(a.id));
    labelLayer.append(label);

    places.set(a.id, { a, p: pp, screen: r.screenMat, hue: new THREE.Color(a.color), seat, door, back, meet, deskYaw: Math.atan2(deskDir.x, deskDir.z),
      path: [], at: 'seat', walls, label, state: 'idle', phase: i * 1.7, head: new THREE.Vector3() });
  });

  // smoke from the rooftop stacks and the reactor chimneys
  const smokeMap = smokeTexture();
  const puffs = [];
  for (const [k, src] of smokers.entries()) for (let j = 0; j < 5; j++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeMap, color: 0x9fb0a6, transparent: true, opacity: 0.4, depthWrite: false }));
    scene.add(sp);
    puffs.push({ sp, src, life: j / 5, seed: k * 7 + j, big: src.y > 30 ? 3 : 1 });
  }

  // ---- rain: long thin streaks, falling at a slight angle ----
  const RAIN = calm ? 0 : 2600;
  const rainPos = new Float32Array(RAIN * 6);
  for (let i = 0; i < RAIN; i++) {
    const x = (rand() - 0.5) * 110, y = rand() * 60, z = (rand() - 0.5) * 110;
    rainPos.set([x, y, z, x + 0.06, y + 0.9, z + 0.03], i * 6);
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  scene.add(new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x9fb4d8, transparent: true, opacity: 0.28, depthWrite: false })));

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
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.45, 0.78);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(Grade);
  composer.addPass(grade);

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setPixelRatio(ratio);
    composer.setSize(innerWidth, innerHeight);
    grade.uniforms.px.value.set(1 / innerWidth, 1 / innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 1 ? 60 : camera.aspect < 1.5 ? 42 : 34;
    // Keep the helix centred in the space left of the control center.
    if (innerWidth > 860) camera.setViewOffset(innerWidth, innerHeight, 216, 0, innerWidth, innerHeight);
    else camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.22, innerWidth, innerHeight);
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  let busy = false;
  const timer = new THREE.Timer();
  const v = new THREE.Vector3();
  renderer.setAnimationLoop(now => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.1), t = timer.getElapsed();
    if (!calm && !controls.autoRotate && performance.now() - idleSince > 20000) controls.autoRotate = true;
    controls.update();
    grade.uniforms.time.value = t % 100;

    // helix
    const spin = calm ? 0 : (busy ? 0.32 : 0.12);
    helix.rotation.y += dt * spin;
    const pulse = calm ? 1 : 1 + Math.sin(t * (busy ? 3.2 : 1.4)) * 0.12;
    core.material.opacity = 0.2 * pulse;
    helixLight.intensity = (busy ? 120 : 70) * pulse;
    podiumRing.material.color.setRGB(0.5 * pulse, 2.2 * pulse, 1.3 * pulse);
    for (let i = 0; i < moteCount; i++) {
      const s = moteSeed[i];
      s[2] = (s[2] + dt * (busy ? 2.4 : 0.9)) % HELIX_H;
      const a = s[0] + t * 0.3;
      motePos.set([Math.cos(a) * s[1], s[2] + 1.2, Math.sin(a) * s[1]], i * 3);
    }
    moteGeo.attributes.position.needsUpdate = true;

    for (const b of boards) b.material.uniforms.time.value = t;
    for (const c of conduits) c.mat.emissiveIntensity = calm ? 0.3 : 0.15 + 0.4 * Math.max(0, Math.sin(t * (busy ? 5 : 2) - c.k * 0.8));
    if (!calm) for (const [k, r] of reactorGlow.entries()) if (r.isSprite) r.material.opacity = 0.3 + Math.sin(t * 0.9 + k) * 0.08;
    for (const pf of puffs) {
      pf.life = (pf.life + dt * (calm ? 0 : 0.12)) % 1;
      const L = pf.life;
      pf.sp.position.set(pf.src.x + Math.sin(pf.seed + L * 3) * 0.6 * pf.big + L * 2.5 * pf.big, pf.src.y + L * 6 * pf.big, pf.src.z + Math.cos(pf.seed) * 0.4);
      const sz = (1.2 + L * 4) * pf.big;
      pf.sp.scale.set(sz, sz, 1);
      pf.sp.material.opacity = 0.35 * Math.sin(L * Math.PI);
    }
    for (const h of holos) h.blink.visible = calm || Math.sin(t * 2 + h.phase) > 0.6;
    for (let i = 0; i < RAIN && !calm; i++) {
      const o = i * 6;
      rainPos[o + 1] -= dt * 38; rainPos[o + 4] -= dt * 38;
      if (rainPos[o + 1] < 0) { rainPos[o + 1] += 60; rainPos[o + 4] += 60; }
    }
    if (RAIN) rainGeo.attributes.position.needsUpdate = true;

    train.forEach((car, i) => {
      const a = (calm ? 1.2 : t * 0.07) - i * 0.13;
      car.position.set(Math.cos(a) * RAIL_R, RAIL_Y + 1.05, Math.sin(a) * RAIL_R);
      car.rotation.y = -a;
    });

    for (const c of crowd) {
      if (!calm) c.a += dt * c.speed;
      c.p.group.position.set(Math.cos(c.a) * c.r, 0.05, Math.sin(c.a) * c.r);
      c.p.group.rotation.y = -c.a + (c.speed > 0 ? Math.PI : 0);
      animateWalk(c.p, t + c.r, 7.5, !calm);
    }

    for (const p of places.values()) {
      // walk the path (out of the door, to the helix, and back to the desk)
      const goal = p.path[0];
      let walking = false;
      if (goal) {
        v.set(goal.x - p.p.group.position.x, 0, goal.z - p.p.group.position.z);
        const dist = v.length();
        if (dist > 0.08) {
          walking = true;
          p.p.group.position.addScaledVector(v.normalize(), Math.min(dist, dt * 3.2));
          p.p.group.rotation.y = Math.atan2(v.x, v.z);
        } else p.at = p.path.shift().tag;
      }
      const seated = !walking && p.at === 'seat';
      const face = seated ? p.deskYaw : p.at === 'meet' ? Math.atan2(-p.meet.x, -p.meet.z) : p.p.group.rotation.y;
      if (!walking) {
        const turn = Math.atan2(Math.sin(face - p.p.group.rotation.y), Math.cos(face - p.p.group.rotation.y));
        p.p.group.rotation.y += turn * Math.min(1, dt * 5);
      }
      p.p.group.position.y = seated ? 0.3 : 0.27;
      animateWalk(p.p, t + p.phase, 8, walking && !calm);
      const working = p.state === 'working';
      if (seated) {
        // sitting at the desk, typing while working
        p.p.group.children[0].position.y = 0.62;
        p.p.legs[0].rotation.x = p.p.legs[1].rotation.x = -1.45;
        const type = working && !calm ? Math.sin(t * 14 + p.phase) * 0.06 : 0;
        p.p.arms[0].rotation.x = -1.0 + type; p.p.arms[1].rotation.x = -1.0 - type;
      }
      const sit = seated ? -0.3 : 0;
      for (const c of p.p.group.children) if (c !== p.p.group.children[0]) { c.userData.base ??= c.position.y; c.position.y = c.userData.base + sit; }
      p.screen.color.copy(p.hue).multiplyScalar(working ? 1.6 + (calm ? 0 : Math.sin(t * 6 + p.phase) * 0.3) : 0.55);
      const flare = working ? 1.4 + (calm ? 0 : Math.sin(t * 4 + p.phase) * 0.25) : 0.85;
      for (const wall of p.walls) {
        wall.emissiveIntensity = flare;
        wall.emissive.set(p.state === 'error' ? 0xff4455 : 0xffffff);
      }
      p.head.copy(p.p.group.position).y += 2.6;
      v.copy(p.head).project(camera);
      p.label.style.display = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 ? '' : 'none';
      p.label.style.left = `${(v.x + 1) / 2 * innerWidth}px`;
      p.label.style.top = `${(1 - v.y) / 2 * innerHeight}px`;
    }
    composer.render();
  });

  return {
    update(status, waiting, info = {}) {
      busy = !!info.shift;
      lightRungs(info.done ?? 0, busy);
      for (const [id, p] of places) {
        const was = p.state;
        p.state = status[id]?.state ?? 'idle';
        if (was !== p.state || !p.started) {
          p.started = true;
          const pt = (vec, tag) => ({ x: vec.x, z: vec.z, tag });
          if (p.state === 'meeting' && p.at !== 'meet') p.path = [pt(p.back, 'back'), pt(p.door, 'door'), pt(p.meet, 'meet')];
          else if (p.state !== 'meeting' && p.at === 'meet') p.path = [pt(p.door, 'door'), pt(p.back, 'back'), pt(p.seat, 'seat')];
        }
        p.label.className = `label ${p.state}`;
        const note = { working: 'working', meeting: 'standup', error: 'problem' }[p.state];
        const dot = Object.assign(document.createElement('span'), { className: 'dot' });
        dot.append(icon(p.a, 12));
        p.label.replaceChildren(dot, document.createTextNode(note ? `${p.a.name} · ${note}` : p.a.name));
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
