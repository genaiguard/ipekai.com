/* The 3D receipt printer in the home page hero (three.js).
 *
 * This is the source of /assets/printer3d.js. After editing, rebuild it:
 *   mkdir -p /tmp/chipbuild && cd /tmp/chipbuild && npm i three@0.187.0 esbuild@0.24
 *   NODE_PATH=/tmp/chipbuild/node_modules npx esbuild <repo>/assets/printer3d.src.js --bundle \
 *     --format=esm --minify --target=es2020 --legal-comments=eof --outfile=<repo>/assets/printer3d.js
 *
 * The page draws a flat SVG printer first. This builds the printer in 3D,
 * fades it in once it has drawn, and keeps the SVG if WebGL is missing.
 * The inline script on the page owns the state and sends:
 *   printer:print  {receipt, index, animate}  print this receipt
 *   printer:press                             the printer was tapped
 *   panel          'welcome' | ...            which panel is showing
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// DM Mono must be loaded before the canvases are painted for good
const fontsReady = (document.fonts && document.fonts.load)
  ? Promise.all([document.fonts.load('500 60px "DM Mono"'), document.fonts.load('400 24px "DM Mono"')]).catch(() => {})
  : Promise.resolve();

const host = document.querySelector('.poster-obj');
if (host) start();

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
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const canvas = renderer.domElement;
  canvas.className = 'obj-3d';
  canvas.setAttribute('aria-hidden', 'true');
  host.insertBefore(canvas, host.firstChild);

  let dirty = true;
  let running = (document.body.getAttribute('data-panel') || 'welcome') === 'welcome';

  /* ---------- scene, light, camera ---------- */
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.85;
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(-3.5, 5, 5.5);
  scene.add(key);
  const warm = new THREE.DirectionalLight(0xffe2b0, 0.5);
  warm.position.set(4, 1, 3);
  scene.add(warm);

  // the hero box spans 4 world units; the canvas is 1.5x the box
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  camera.position.set(0, 0, 3 / Math.tan(THREE.MathUtils.degToRad(14)));

  const pose = new THREE.Group();     // pointer tilt
  const model = new THREE.Group();    // printer + paper, a nudge while printing
  pose.add(model);
  scene.add(pose);
  model.position.y = 0.3;

  /* ---------- the printer ---------- */
  const BODY_W = 2.6, BODY_H = 1.15, BODY_D = 2.2, BODY_Y = -1.5;
  const TOP = BODY_Y + BODY_H / 2;
  const shell = new THREE.MeshPhysicalMaterial({ color: 0xf0ede5, roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const graphite = new THREE.MeshPhysicalMaterial({ color: 0x2a2d34, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xdadbdd, metalness: 1, roughness: 0.28 });

  const body = new THREE.Mesh(new RoundedBoxGeometry(BODY_W, BODY_H, BODY_D, 6, 0.24), shell);
  body.position.y = BODY_Y;
  model.add(body);

  // the paper cover over the roll, at the back
  const lid = new THREE.Mesh(new RoundedBoxGeometry(2.3, 0.36, 1.12, 6, 0.16), graphite);
  lid.position.set(0, TOP + 0.08, -0.45);
  model.add(lid);

  // paper slot and the serrated tear bar in front of it
  const SLOT_Z = 0.17;
  const slot = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.04, 0.09), new THREE.MeshBasicMaterial({ color: 0x0c0d10 }));
  slot.position.set(0, TOP + 0.005, SLOT_Z);
  model.add(slot);
  const bar = new THREE.Mesh(new RoundedBoxGeometry(2.04, 0.06, 0.07, 2, 0.025), steel);
  bar.position.set(0, TOP + 0.035, SLOT_Z + 0.1);
  model.add(bar);

  // amber feed button on top, front right
  const button = new THREE.Group();
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.17, 0.08, 40),
    new THREE.MeshPhysicalMaterial({ color: 0xffbf00, roughness: 0.35, clearcoat: 0.8, emissive: 0x3a2400 })
  );
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 40), graphite);
  ring.position.y = -0.03;
  button.add(ring, cap);
  button.position.set(0.86, TOP + 0.04, 0.72);
  model.add(button);

  // status light on the front face
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffb000, toneMapped: false }));
  led.position.set(0.98, BODY_Y - 0.12, BODY_D / 2 + 0.005);
  model.add(led);

  // "IPEKAI" on the front
  const badge = (() => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    const paint = () => {
      const x = c.getContext('2d');
      x.clearRect(0, 0, c.width, c.height);
      x.fillStyle = '#8f8c84';
      x.font = '500 92px "DM Mono", ui-monospace, monospace';
      spaced(x, 'IPEKAI', 60, 132, 34, 'left');
      x.fillStyle = '#aaa79f';
      x.font = '400 46px "DM Mono", ui-monospace, monospace';
      spaced(x, 'SOLUTIONS', 64, 204, 16, 'left');
      t.needsUpdate = true;
      dirty = true;
    };
    paint();
    fontsReady.then(paint);
    return t;
  })();
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 0.4),
    new THREE.MeshBasicMaterial({ map: badge, transparent: true, toneMapped: false, depthWrite: false })
  );
  plate.position.set(-0.36, BODY_Y - 0.06, BODY_D / 2 + 0.004);
  model.add(plate);

  /* ---------- paper ---------- */
  const PAPER_W = 1.75, PAPER_L = 2.6, SEG = 72;
  const TEX_W = 600, TEX_H = Math.round(600 * PAPER_L / PAPER_W);
  const EXIT = new THREE.Vector3(0, TOP + 0.01, SLOT_Z);
  const paperBack = new THREE.MeshStandardMaterial({ color: 0xf6f4ee, roughness: 0.9, side: THREE.BackSide });

  // the strip leans back a little and curls more the higher it gets
  function lean(s) { return 0.07 + 0.5 * Math.pow(s / PAPER_L, 2.2); }

  function makeStrip(receipt, index) {
    const c = document.createElement('canvas');
    c.width = TEX_W;
    c.height = TEX_H;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    const paint = () => { drawReceipt(c.getContext('2d'), receipt, index); tex.needsUpdate = true; dirty = true; };
    paint();
    fontsReady.then(paint);

    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array((SEG + 1) * 2 * 3);
    const uv = new Float32Array((SEG + 1) * 2 * 2);
    const idx = [];
    for (let j = 0; j < SEG; j++) {
      const a = j * 2, b = a + 1, cc = a + 2, d = a + 3;
      idx.push(a, b, cc, b, d, cc);   // front face toward the camera
    }
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

    const front = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.9, alphaTest: 0.5, side: THREE.FrontSide });
    const back = paperBack.clone();
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, front), new THREE.Mesh(geo, back));
    model.add(group);
    const strip = { group, geo, tex, front, back, length: 0, state: 'printing', t0: 0 };
    shape(strip, 0);
    return strip;
  }

  // lay the strip out for `len` of paper outside the slot
  function shape(strip, len) {
    strip.length = len;
    const pos = strip.geo.attributes.position.array;
    const uv = strip.geo.attributes.uv.array;
    let y = EXIT.y, z = EXIT.z, s = 0;
    const ds = len / SEG;
    for (let j = 0; j <= SEG; j++) {
      // j = 0 at the slot, j = SEG at the tip
      const v = 1 - (len - s) / PAPER_L;        // the tip shows the top of the receipt
      for (let k = 0; k < 2; k++) {
        const o = (j * 2 + k);
        pos[o * 3] = (k === 0 ? -1 : 1) * PAPER_W / 2;
        pos[o * 3 + 1] = y;
        pos[o * 3 + 2] = z;
        uv[o * 2] = k;
        uv[o * 2 + 1] = v;
      }
      const th = lean(s);
      y += Math.cos(th) * ds;
      z -= Math.sin(th) * ds;
      s += ds;
    }
    strip.geo.attributes.position.needsUpdate = true;
    strip.geo.attributes.uv.needsUpdate = true;
    strip.geo.computeVertexNormals();
    strip.geo.computeBoundingSphere();
    dirty = true;
  }

  let strip = null;
  const torn = [];
  const PRINT_MS = 1400, TEAR_MS = 620;

  function print(receipt, index, animate) {
    const now = performance.now();
    let wait = 0;
    if (strip) {
      tear(strip, now, animate);
      wait = animate ? 160 : 0;
    }
    strip = makeStrip(receipt, index);
    strip.t0 = now + wait;
    if (!animate || reduce) { shape(strip, PAPER_L); strip.state = 'done'; }
    kick();
  }

  function tear(s, now, animate) {
    s.state = 'torn';
    s.t0 = now;
    s.dir = Math.random() < 0.5 ? -1 : 1;
    s.front.transparent = s.back.transparent = true;
    if (!animate || reduce) { dispose(s); return; }
    torn.push(s);
  }

  function dispose(s) {
    model.remove(s.group);
    s.geo.dispose();
    s.tex.dispose();
    s.front.dispose();
    s.back.dispose();
    dirty = true;
  }

  // line by line, like a thermal head: short quick steps
  function feed(p) {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    const lines = 30;
    const q = p * lines;
    const base = Math.floor(q);
    const f = Math.min(1, (q - base) * 2.2);
    return (base + f * f * (3 - 2 * f)) / lines;
  }

  /* ---------- receipts ---------- */
  function spaced(ctx, text, x, y, spacing, align) {
    const chars = [...text];
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
    let cx = align === 'center' ? x - total / 2 : x;
    chars.forEach((ch, k) => { ctx.fillText(ch, cx, y); cx += widths[k] + spacing; });
  }

  function wrap(ctx, text, width) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    words.forEach((w) => {
      const tryLine = line ? line + ' ' + w : w;
      if (ctx.measureText(tryLine).width <= width || !line) line = tryLine;
      else { lines.push(line); line = w; }
    });
    if (line) lines.push(line);
    return lines;
  }

  function hash(str) {
    let h = 2166136261;
    for (let k = 0; k < str.length; k++) { h ^= str.charCodeAt(k); h = Math.imul(h, 16777619); }
    return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 1000) / 1000; };
  }

  function drawReceipt(x, r, index) {
    const W = TEX_W, H = TEX_H, P = 40, INK = '#221f1a', FADED = '#7d796f';
    const MONO = '"DM Mono", ui-monospace, monospace';
    x.globalCompositeOperation = 'source-over';
    x.clearRect(0, 0, W, H);
    x.fillStyle = '#fdfcf8';
    x.fillRect(0, 0, W, H);
    // torn top edge
    x.globalCompositeOperation = 'destination-out';
    x.beginPath();
    for (let i = 0; i <= W; i += 24) { x.moveTo(i, 0); x.lineTo(i + 12, 15); x.lineTo(i + 24, 0); }
    x.fill();
    x.globalCompositeOperation = 'source-over';
    x.textBaseline = 'alphabetic';

    let y = 0;
    const rule = () => {
      x.save();
      x.strokeStyle = '#b3afa4';
      x.lineWidth = 3;
      x.setLineDash([10, 8]);
      x.beginPath();
      x.moveTo(P, y);
      x.lineTo(W - P, y);
      x.stroke();
      x.restore();
      y += 50;
    };
    const fit = (text, weight, start, min, maxLines) => {
      let size = start, lines;
      for (;;) {
        x.font = weight + ' ' + size + 'px ' + MONO;
        lines = wrap(x, text, W - 2 * P);
        if ((lines.length <= maxLines && lines.every((l) => x.measureText(l).width <= W - 2 * P)) || size <= min) break;
        size -= 4;
      }
      return { size, lines };
    };
    const row = (label, value, strong) => {
      x.font = (strong ? '500 ' : '400 ') + '30px ' + MONO;
      x.textAlign = 'left';
      x.fillStyle = INK;
      x.fillText(label, P, y);
      const vw = x.measureText(value).width;
      x.textAlign = 'right';
      if (strong) {
        x.fillRect(W - P - vw - 16, y - 30, vw + 32, 42);
        x.fillStyle = '#fdfcf8';
      }
      x.fillText(value, W - P - (strong ? 0 : 0), y);
      x.textAlign = 'left';
      x.fillStyle = '#c4c0b6';
      const lw = x.measureText(label).width;
      for (let dx = P + lw + 14; dx < W - P - vw - (strong ? 30 : 14); dx += 12) x.fillRect(dx, y - 8, 4, 4);
      y += 50;
    };
    const center = (text, font, color, spacing) => {
      x.font = font;
      x.fillStyle = color;
      x.textAlign = 'left';
      spaced(x, text, W / 2, y, spacing || 0, 'center');
    };

    if (r.intro) {
      y = 120;
      center('IPEKAI', '500 96px ' + MONO, INK, 22);
      y += 46;
      center('SOLUTIONS', '400 30px ' + MONO, FADED, 12);
      y += 62;
      const t = fit(r.text, '400', 30, 24, 2);
      x.fillStyle = INK;
      x.textAlign = 'center';
      t.lines.forEach((l) => { x.fillText(l, W / 2, y); y += t.size * 1.35; });
      y += 4;
      rule();
      (r.items || []).forEach((it) => {
        x.font = '400 27px ' + MONO;
        x.fillStyle = INK;
        x.textAlign = 'left';
        x.fillText(it[0].toUpperCase(), P, y);
        x.textAlign = 'right';
        x.fillStyle = it[1] === 'LIVE' ? INK : FADED;
        x.fillText(it[1], W - P, y);
        y += 44;
      });
      y += 2;
      rule();
      row('TOTAL', r.total, true);
    } else {
      y = 70;
      center('IPEKAI SOLUTIONS', '500 28px ' + MONO, FADED, 7);
      y += 42;
      x.font = '400 24px ' + MONO;
      x.fillStyle = FADED;
      x.textAlign = 'left';
      x.fillText('No. ' + String(index).padStart(4, '0'), P, y);
      x.textAlign = 'right';
      x.fillText(r.date || '', W - P, y);
      y += 34;
      rule();
      const name = fit(r.title.toUpperCase(), '500', 92, 44, 2);
      x.fillStyle = INK;
      x.textAlign = 'left';
      y += name.size * 0.42;
      name.lines.forEach((l) => { x.fillText(l, P, y); y += name.size * 1.08; });
      y += 6;
      const t = fit(r.text, '400', 32, 26, 3);
      t.lines.forEach((l) => { x.fillText(l, P, y); y += t.size * 1.3; });
      y += 12;
      rule();
      (r.rows || []).forEach((it, k) => row(it[0].toUpperCase(), it[1], k === 0));
      rule();
    }

    // barcode and a thank-you, if there is room
    if (y + 80 < H - 50) {
      const rnd = hash(r.title || 'ipekai');
      let bx = P;
      x.fillStyle = INK;
      while (bx < W - P) {
        const w = 3 + Math.floor(rnd() * 4) * 2;
        if (rnd() > 0.35) x.fillRect(bx, y - 18, w, 72);
        bx += w + 4;
      }
      y += 100;
    }
    if (y < H - 20) center(r.foot || 'THANK YOU', '400 24px ' + MONO, FADED, 6);
  }

  /* ---------- pose ---------- */
  const BASE_X = 0.3, BASE_Y = -0.42;
  let aimX = 0, aimY = 0, curX = BASE_X, curY = BASE_Y, lastPointer = -1e9, pressAt = -1e9;
  if (fine && !reduce) {
    window.addEventListener('pointermove', (e) => {
      if (!running) return;
      const r = host.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2);
      const dy = (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2);
      aimY = Math.max(-1, Math.min(1, dx)) * 0.4;
      aimX = Math.max(-1, Math.min(1, dy)) * 0.22;
      lastPointer = performance.now();
      kick();
    }, { passive: true });
  }

  /* ---------- size ---------- */
  function resize() {
    const w = host.clientWidth * 1.5;
    if (!w) return;
    renderer.setSize(w, w, false);
    dirty = true;
    kick();
  }
  new ResizeObserver(resize).observe(host);

  /* ---------- loop ---------- */
  let raf = 0, last = performance.now(), shown = false;

  function frame(now) {
    raf = 0;
    const dt = Math.min(now - last, 64);
    last = now;
    const t = now / 1000;
    let moving = false;

    // printing
    if (strip && strip.state === 'printing') {
      const p = (now - strip.t0) / PRINT_MS;
      shape(strip, PAPER_L * feed(p));
      led.material.color.setHex(Math.floor(now / 90) % 2 ? 0xffd34d : 0x6b4a00);
      model.position.x = p > 0 && p < 1 ? Math.sin(now * 0.09) * 0.006 : 0;
      if (p >= 1) { strip.state = 'done'; led.material.color.setHex(0xffb000); model.position.x = 0; }
      moving = true;
    }
    // torn receipts drift up and away
    for (let k = torn.length - 1; k >= 0; k--) {
      const s = torn[k];
      const p = Math.min(1, (now - s.t0) / TEAR_MS);
      const e = 1 - Math.pow(1 - p, 3);
      s.group.position.set(s.dir * 0.5 * e, 1.1 * e, 0.25 * e);
      s.group.rotation.set(0, 0, -s.dir * 0.32 * e);
      s.front.opacity = s.back.opacity = 1 - p;
      if (p >= 1) { dispose(s); torn.splice(k, 1); } else moving = true;
    }
    // the button dips when tapped
    const bp = (now - pressAt) / 260;
    if (bp >= 0 && bp < 1) { button.position.y = TOP + 0.04 - Math.sin(bp * Math.PI) * 0.035; moving = true; }
    else button.position.y = TOP + 0.04;

    if (!reduce) {
      const idle = now - lastPointer > 2500;
      const wantX = BASE_X + (idle ? Math.sin(t * 0.33) * 0.04 : aimX);
      const wantY = BASE_Y + (idle ? Math.sin(t * 0.45) * 0.14 : aimY);
      const ease = 1 - Math.pow(0.0025, dt / 1000);
      curX += (wantX - curX) * ease;
      curY += (wantY - curY) * ease;
      moving = true;
    } else {
      curX = BASE_X;
      curY = BASE_Y;
    }
    pose.rotation.set(curX, curY, 0);

    if (dirty || moving) {
      renderer.render(scene, camera);
      dirty = false;
      if (!shown) { shown = true; host.classList.add('has-3d'); }
    }
    if (running && !document.hidden && (moving || dirty)) raf = requestAnimationFrame(frame);
  }

  function kick() {
    if (!raf && running && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  document.addEventListener('printer:print', (e) => print(e.detail.receipt, e.detail.index, e.detail.animate));
  document.addEventListener('printer:press', () => { pressAt = performance.now(); kick(); });
  document.addEventListener('panel', (e) => {
    running = e.detail === 'welcome';
    if (running) { dirty = true; kick(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirty = true; kick(); } });

  resize();
  // print what the page is showing now, as the entrance
  if (window.__receipt) print(window.__receipt, window.__receiptIndex || 0, true);
}

