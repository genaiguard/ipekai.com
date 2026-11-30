/* The 3D chip in the home page hero (three.js).
 *
 * This is the source of /assets/chip3d.js. After editing, rebuild it:
 *   mkdir -p /tmp/chipbuild && cd /tmp/chipbuild && npm i three@0.187.0 esbuild@0.24
 *   NODE_PATH=/tmp/chipbuild/node_modules npx esbuild <repo>/assets/chip3d.src.js --bundle --format=esm --minify --target=es2020 \
 *     --legal-comments=eof --outfile=<repo>/assets/chip3d.js
 *
 * The page draws an SVG chip first. This script builds the same chip in 3D
 * (graphite package, gull-wing gold leads, metal lid, LED matrix), fades it
 * in over the SVG once it has drawn a frame, and keeps the SVG if WebGL is
 * missing. The inline script on the page still owns the state: it sends
 *   chip:draw  {rows, animate}  the 16 x 12 glyph to show
 *   chip:press                  the chip was clicked
 *   panel      'welcome' | ...  which panel is showing
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const host = document.querySelector('.poster-chip');
const button = host && host.querySelector('.chip');
if (host && button) start();

function start() {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = window.matchMedia('(hover: hover)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) {
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setClearColor(0x000000, 0);

  const canvas = renderer.domElement;
  canvas.className = 'chip-3d';
  canvas.setAttribute('aria-hidden', 'true');
  host.insertBefore(canvas, host.firstChild);

  let dirty = true;          // something changed: render the next frame
  let ledsMoving = false;    // LEDs are fading between two glyphs

  /* ---------- scene, light, camera ---------- */
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 1.15;
  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(-3.5, 4.5, 6);
  scene.add(key);
  const warm = new THREE.DirectionalLight(0xffe6b8, 0.55);
  warm.position.set(4, -3, 3);
  scene.add(warm);

  // the chip spans 4 world units like the SVG's 400; the canvas is 1.5x the chip box
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  camera.position.set(0, 0, 3 / Math.tan(THREE.MathUtils.degToRad(14)));

  const pose = new THREE.Group();   // pointer tilt + float
  const chip = new THREE.Group();   // the model, a little press on click
  pose.add(chip);
  scene.add(pose);
  chip.scale.setScalar(1.06);
  const SIZE = 1.06;

  /* ---------- geometry helpers ---------- */
  function roundedRect(w, h, r) {
    const s = new THREE.Shape();
    const x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }
  // a rounded slab of outer size w x h, from z = 0 up to depth + 2 * bevel
  function slab(w, h, r, depth, bevel) {
    const g = new THREE.ExtrudeGeometry(
      roundedRect(w - 2 * bevel, h - 2 * bevel, Math.max(r - bevel, 0.01)),
      { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 14 }
    );
    g.translate(0, 0, bevel);
    return g;
  }

  /* ---------- package ---------- */
  const BODY = 2.92, BODY_T = 0.36;
  const body = new THREE.Mesh(
    slab(BODY, BODY, 0.42, BODY_T - 0.1, 0.05),
    new THREE.MeshPhysicalMaterial({ color: 0x0b0c0f, roughness: 0.5, metalness: 0.05, clearcoat: 0.9, clearcoatRoughness: 0.12, envMapIntensity: 0.35 })
  );
  chip.add(body);

  const pin1 = new THREE.Mesh(
    new THREE.CircleGeometry(0.065, 28),
    new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 0.8 })
  );
  pin1.position.set(-1.16, 1.16, BODY_T + 0.001);
  chip.add(pin1);

  /* ---------- metal lid ---------- */
  const LID_Z = BODY_T, LID_T = 0.085;
  const lid = new THREE.Mesh(
    slab(2.24, 2.24, 0.24, LID_T - 0.05, 0.025),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.26, clearcoat: 0.6, clearcoatRoughness: 0.1, envMapIntensity: 1.8 })
  );
  lid.position.z = LID_Z;
  chip.add(lid);
  const TOP = LID_Z + LID_T;

  /* ---------- LED window ---------- */
  const WIN_Y = 0.21;
  const win = new THREE.Mesh(
    slab(1.92, 1.5, 0.12, 0.004, 0),
    new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.55, metalness: 0.1 })
  );
  win.position.set(0, WIN_Y, TOP);
  chip.add(win);

  const COLS = 16, ROWS = 12, PITCH = 0.11, N = COLS * ROWS;
  const OFF = new THREE.Color(0x262a32), ON = new THREE.Color(0xffc21a);
  const ledGeo = new THREE.SphereGeometry(0.041, 14, 10);
  ledGeo.scale(1, 1, 0.45);
  const leds = new THREE.InstancedMesh(ledGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), N);

  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const glow = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.27, 0.27),
    new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffa600, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }),
    N
  );
  const ledPos = [];
  const m4 = new THREE.Matrix4();
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const p = new THREE.Vector3((i - (COLS - 1) / 2) * PITCH, WIN_Y + ((ROWS - 1) / 2 - j) * PITCH, TOP + 0.006);
      ledPos.push(p);
      const n = j * COLS + i;
      m4.makeTranslation(p.x, p.y, p.z);
      leds.setMatrixAt(n, m4);
      leds.setColorAt(n, OFF);
      m4.makeScale(0.0001, 0.0001, 1).setPosition(p.x, p.y, p.z + 0.012);
      glow.setMatrixAt(n, m4);
    }
  }
  glow.renderOrder = 2;
  chip.add(leds);
  chip.add(glow);

  // a pane of glass over the matrix, for reflections
  const glass = new THREE.Mesh(
    slab(1.92, 1.5, 0.12, 0.002, 0),
    new THREE.MeshPhysicalMaterial({ color: 0x000000, metalness: 0, roughness: 0.06, clearcoat: 1, transparent: true, opacity: 0.18 })
  );
  glass.position.set(0, WIN_Y, TOP + 0.03);
  chip.add(glass);

  /* ---------- engraving ---------- */
  const engrave = (() => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 320;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    function spaced(ctx, text, cx, y, spacing) {
      const widths = [...text].map((ch) => ctx.measureText(ch).width);
      const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
      let x = cx - total / 2;
      [...text].forEach((ch, k) => { ctx.fillText(ch, x, y); x += widths[k] + spacing; });
    }
    function paint() {
      const x = c.getContext('2d');
      x.clearRect(0, 0, c.width, c.height);
      x.textBaseline = 'alphabetic';
      x.fillStyle = '#7d8086';
      x.font = '500 96px "DM Mono", ui-monospace, monospace';
      spaced(x, 'IPEKAI', 512, 108, 35);
      x.fillStyle = '#9b9ea3';
      x.font = '400 54px "DM Mono", ui-monospace, monospace';
      spaced(x, 'SOLUTIONS', 512, 212, 22);
      t.needsUpdate = true;
      dirty = true;
    }
    paint();
    if (document.fonts && document.fonts.load) {
      Promise.all([document.fonts.load('500 96px "DM Mono"'), document.fonts.load('400 54px "DM Mono"')]).then(paint, () => {});
    }
    return t;
  })();
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 0.5),
    new THREE.MeshBasicMaterial({ map: engrave, transparent: true, toneMapped: false, depthWrite: false })
  );
  label.position.set(0, -0.91, TOP + 0.002);
  chip.add(label);

  /* ---------- gull-wing leads, 8 per side ---------- */
  const leadShape = (() => {
    const t = 0.045, drop = 0.26;
    const s = new THREE.Shape();
    s.moveTo(-0.06, t / 2);
    s.lineTo(0.09, t / 2);
    s.lineTo(0.19, -drop + t / 2);
    s.lineTo(0.33, -drop + t / 2);
    s.lineTo(0.33, -drop - t / 2);
    s.lineTo(0.17, -drop - t / 2);
    s.lineTo(0.07, -t / 2);
    s.lineTo(-0.06, -t / 2);
    s.closePath();
    return s;
  })();
  const leadGeo = new THREE.ExtrudeGeometry(leadShape, {
    depth: 0.11, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 1
  });
  leadGeo.translate(0, 0, -0.055);
  // shape x -> outward (world +y), shape y -> world z, extrusion -> world x
  leadGeo.applyMatrix4(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)
  ));
  const leads = new THREE.InstancedMesh(
    leadGeo,
    new THREE.MeshStandardMaterial({ color: 0xf7d06e, metalness: 1, roughness: 0.18 }),
    32
  );
  const along = [-0.99, -0.705, -0.42, -0.135, 0.135, 0.42, 0.705, 0.99];
  const rot = new THREE.Matrix4();
  const at = new THREE.Matrix4();
  let n = 0;
  for (let side = 0; side < 4; side++) {
    rot.makeRotationZ(side * Math.PI / 2);
    along.forEach((a) => {
      at.makeTranslation(a, BODY / 2, BODY_T / 2);
      leads.setMatrixAt(n++, rot.clone().multiply(at));
    });
  }
  chip.add(leads);

  /* ---------- LED state ---------- */
  const level = new Float32Array(N);        // 0..1 shown
  const target = new Float32Array(N);       // 0 or 1 wanted
  const startAt = new Float64Array(N);      // when this dot may start moving
  const delay = new Float32Array(N).map(() => (reduce ? 0 : Math.random() * 280));
  const tmpC = new THREE.Color();

  function draw(rows, animate) {
    const now = performance.now();
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const k = j * COLS + i;
        target[k] = rows && rows[j] && rows[j].charAt(i) === '#' ? 1 : 0;
        startAt[k] = now + (animate ? delay[k] : 0);
        if (!animate) level[k] = target[k];
      }
    }
    ledsMoving = true;
    dirty = true;
    if (!animate) applyLeds();
    kick();
  }

  function applyLeds() {
    for (let k = 0; k < N; k++) {
      const v = level[k];
      tmpC.copy(OFF).lerp(ON, v);
      leds.setColorAt(k, tmpC);
      const p = ledPos[k];
      const s = Math.max(v, 0.0001);
      m4.makeScale(s, s, 1).setPosition(p.x, p.y, p.z + 0.012);
      glow.setMatrixAt(k, m4);
    }
    leds.instanceColor.needsUpdate = true;
    glow.instanceMatrix.needsUpdate = true;
  }

  function stepLeds(now, dt) {
    if (!ledsMoving) return;
    let still = true;
    const speed = dt / 140;
    for (let k = 0; k < N; k++) {
      if (level[k] === target[k]) continue;
      still = false;
      if (now < startAt[k]) continue;
      const d = target[k] - level[k];
      level[k] = Math.abs(d) <= speed ? target[k] : level[k] + Math.sign(d) * speed;
    }
    applyLeds();
    dirty = true;
    if (still) ledsMoving = false;
  }

  /* ---------- pose: pointer tilt, float, press ---------- */
  const BASE_X = 0.16, BASE_Y = -0.22;
  let aimX = 0, aimY = 0, curX = BASE_X, curY = BASE_Y, lastPointer = -1e9, pressAt = -1e9;
  if (fine && !reduce) {
    window.addEventListener('pointermove', (e) => {
      if (!running) return;
      const r = host.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2);
      const dy = (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2);
      aimY = Math.max(-1, Math.min(1, dx)) * 0.55;
      aimX = Math.max(-1, Math.min(1, dy)) * 0.42;
      lastPointer = performance.now();
      kick();
    }, { passive: true });
  }
  document.addEventListener('chip:press', () => { pressAt = performance.now(); kick(); });
  document.addEventListener('chip:draw', (e) => draw(e.detail.rows, e.detail.animate));

  const shadow = host.querySelector('.chip-shadow');

  /* ---------- size ---------- */
  function resize() {
    const w = host.clientWidth * 1.5;
    if (!w) return;
    renderer.setSize(w, w, false);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    dirty = true;
    kick();
  }
  new ResizeObserver(resize).observe(host);

  /* ---------- loop ---------- */
  let running = document.body.getAttribute('data-panel') !== 'products' &&
                document.body.getAttribute('data-panel') !== 'guides' &&
                document.body.getAttribute('data-panel') !== 'about';
  let raf = 0, last = performance.now(), shown = false;

  function frame(now) {
    raf = 0;
    const dt = Math.min(now - last, 64);
    last = now;
    const t = now / 1000;

    stepLeds(now, dt);

    let moving = ledsMoving;
    if (!reduce) {
      const idle = now - lastPointer > 2500;
      const wantX = BASE_X + (idle ? Math.sin(t * 0.37) * 0.07 : aimX);
      const wantY = BASE_Y + (idle ? Math.sin(t * 0.5) * 0.16 : aimY);
      const ease = 1 - Math.pow(0.0025, dt / 1000);
      curX += (wantX - curX) * ease;
      curY += (wantY - curY) * ease;
      const f = Math.sin(t * 0.97);
      pose.position.y = f * 0.09;
      if (shadow) {
        shadow.style.transform = 'scale(' + (0.94 - f * 0.05).toFixed(3) + ')';
        shadow.style.opacity = (0.85 - f * 0.15).toFixed(3);
      }
      moving = true;
    } else {
      curX = BASE_X;
      curY = BASE_Y;
    }
    pose.rotation.set(curX, curY, 0);

    const p = (now - pressAt) / 240;
    const press = p >= 0 && p < 1 ? Math.sin(p * Math.PI) * 0.05 : 0;
    chip.scale.setScalar(SIZE * (1 - press));
    if (press) moving = true;

    if (dirty || moving) {
      renderer.render(scene, camera);
      dirty = false;
      if (!shown) {
        shown = true;
        host.classList.add('has-3d');
      }
    }
    if (running && !document.hidden && (moving || dirty)) raf = requestAnimationFrame(frame);
  }

  function kick() {
    if (!raf && running && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  document.addEventListener('panel', (e) => {
    running = e.detail === 'welcome';
    if (running) { dirty = true; kick(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirty = true; kick(); } });

  draw(window.__chipRows || null, false);
  resize();
}
