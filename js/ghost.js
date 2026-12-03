// A floating 3D Ghost for each class card on the class hub, made in code
// with three.js (no Bungie models). Built like the game's Ghost: a dark core
// with one glowing lens, inside a shell of bevelled, worn metal plates with
// light leaking through the gaps. The plates breathe, and every few seconds
// pop open and twist like a Ghost talking; the eye blinks and follows you.
// Each class gets its own shell:
//   titan   heavy gunmetal plates, a red crest and side guards, amber eye
//   hunter  sleek navy shell swept back into a long spike, teal fins
//   warlock ivory and gold shell, a halo and orbiting shards
// mountGhost(canvas, cls) draws into the canvas until it is removed; it only
// animates while the canvas is on screen and the tab is visible.
// Preview one big: serve the repo and open tools/ghost-preview.html.

import * as THREE from './vendor/three.min.js?v=b5486c1';

const { Vector3 } = THREE;

const STYLES = {
  titan: {
    shape: { fz: 0.95, bz: 1.05, ty: 0.95, dy: 0.85, sx: 1.12, thick: 0.15, inset: 0.9, cut: 0.46 },
    plate: { color: 0x8a909c, metalness: 0.75, roughness: 0.42 },
    trim: { color: 0xc4462a, metalness: 0.5, roughness: 0.45 },
    eye: 0xffb347, rim: 0xff6a3d, yaw: 0.32, wear: 0.55,
  },
  hunter: {
    shape: { fz: 0.9, bz: 1.95, ty: 0.78, dy: 0.7, sx: 0.86, thick: 0.08, inset: 0.86, cut: 0.42 },
    plate: { color: 0x3a5272, metalness: 0.7, roughness: 0.36 },
    trim: { color: 0x36c3d9, metalness: 0.55, roughness: 0.3 },
    eye: 0x7fe9ff, rim: 0x3fd6ff, yaw: -0.38, wear: 0.4,
  },
  warlock: {
    shape: { fz: 0.95, bz: 1.2, ty: 1.0, dy: 0.95, sx: 1.0, thick: 0.09, inset: 0.82, cut: 0.44 },
    plate: { color: 0xf1e8d2, metalness: 0.2, roughness: 0.5 },
    trim: { color: 0xe2b04a, metalness: 0.95, roughness: 0.25 },
    eye: 0xfff1b0, rim: 0xffd36b, yaw: 0.36, wear: 0.3,
  },
};

const lerp = (a, b, t) => a.clone().add(b.clone().sub(a).multiplyScalar(t));

// One shell plate: the polygon shrunk toward its middle (so plates have gaps),
// a bevelled top face, side walls and a back, with flat UVs for the panel
// texture.
function plateGeometry(points, thick, inset, bevel = 0.14) {
  const c = points.reduce((s, p) => s.add(p), new Vector3()).multiplyScalar(1 / points.length);
  const n = c.clone().normalize();
  const rim = points.map((p) => lerp(c, p, inset));
  const top = rim.map((p) => lerp(c, p, 1 - bevel).addScaledVector(n, 0.012));
  const edge = rim.map((p) => p.clone().addScaledVector(n, -Math.min(0.03, thick * 0.3)));
  const back = rim.map((p) => p.clone().addScaledVector(n, -thick));
  const e1 = rim[0].clone().sub(c).normalize();
  const e2 = n.clone().cross(e1).normalize();
  const pos = [];
  const uv = [];
  const put = (p) => {
    pos.push(p.x, p.y, p.z);
    const d = p.clone().sub(c);
    uv.push(d.dot(e1) * 0.9 + 0.5, d.dot(e2) * 0.9 + 0.5);
  };
  const tri = (a, b, d) => { put(a); put(b); put(d); };
  const quad = (a, b, d, e) => { tri(a, b, d); tri(a, d, e); };
  const m = rim.length;
  for (let i = 1; i < m - 1; i++) {
    tri(top[0], top[i], top[i + 1]);
    tri(back[0], back[i + 1], back[i]);
  }
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    quad(top[i], edge[i], edge[j], top[j]);
    quad(edge[i], back[i], back[j], edge[j]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return { geo, normal: n };
}

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Worn panel metal: light base, panel lines, scratches and chipped edges.
// Used as the plates' colour map (tinted by the material colour).
function panelTexture(wear) {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      const v = 200 + Math.random() * 55;
      g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    g.strokeStyle = 'rgba(40,44,52,0.55)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(s * 0.18, s * 0.5); g.lineTo(s * 0.82, s * 0.5);
    g.moveTo(s * 0.5, s * 0.2); g.lineTo(s * 0.5, s * 0.48);
    g.moveTo(s * 0.3, s * 0.68); g.lineTo(s * 0.7, s * 0.68);
    g.stroke();
    g.fillStyle = 'rgba(40,44,52,0.5)';
    for (const [x, y] of [[0.3, 0.36], [0.7, 0.36], [0.5, 0.8]]) {
      g.beginPath(); g.arc(x * s, y * s, 3, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = `rgba(90,90,96,${0.35 * wear})`;
    g.lineWidth = 1;
    for (let i = 0; i < 60 * wear; i++) {
      const x = Math.random() * s;
      const y = Math.random() * s;
      const a = Math.random() * Math.PI;
      const l = 6 + Math.random() * 26;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    for (let i = 0; i < 40 * wear; i++) {
      const v = 120 + Math.random() * 60;
      g.fillStyle = `rgba(${v},${v - 6},${v - 12},0.55)`;
      g.beginPath();
      g.arc(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
}

// The lens: bright pupil, coloured iris with spokes and rings, dark edge.
function irisTexture(color) {
  const col = new THREE.Color(color);
  const rgb = (k, a = 1) => `rgba(${Math.round(col.r * 255 * k)},${Math.round(col.g * 255 * k)},${Math.round(col.b * 255 * k)},${a})`;
  return canvasTexture(256, (g, s) => {
    const r = s / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.16, '#ffffff');
    grad.addColorStop(0.24, rgb(1));
    grad.addColorStop(0.62, rgb(0.75));
    grad.addColorStop(0.86, rgb(0.35));
    grad.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 3;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath();
      g.moveTo(r + Math.cos(a) * r * 0.3, r + Math.sin(a) * r * 0.3);
      g.lineTo(r + Math.cos(a) * r * 0.8, r + Math.sin(a) * r * 0.8);
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 2;
    for (const k of [0.3, 0.8]) {
      g.beginPath(); g.arc(r, r, r * k, 0, Math.PI * 2); g.stroke();
    }
  });
}

function glowTexture() {
  return canvasTexture(64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
}

export function makeGhost(cls) {
  const st = STYLES[cls] || STYLES.titan;
  const s = st.shape;
  const ghost = new THREE.Group();
  const shell = new THREE.Group();
  ghost.add(shell);
  const panel = panelTexture(st.wear);
  const mat = (m) => new THREE.MeshStandardMaterial({ ...m, map: panel, flatShading: true, side: THREE.DoubleSide });
  const plateMat = mat(st.plate);
  const trimMat = mat(st.trim);
  const plates = [];
  const addPlate = (points, material, thick = s.thick, inset = s.inset) => {
    const { geo, normal } = plateGeometry(points, thick, inset);
    const mesh = new THREE.Mesh(geo, material);
    mesh.userData.normal = normal;
    mesh.userData.phase = plates.length * 0.9;
    // Twist axis for the "talking" pop: across the plate.
    mesh.userData.axis = new Vector3(0, 1, 0).cross(normal).normalize();
    if (mesh.userData.axis.lengthSq() < 0.01) mesh.userData.axis.set(1, 0, 0);
    shell.add(mesh);
    plates.push(mesh);
    return mesh;
  };

  // The shell: an octahedron, stretched per class, opened at the front for the
  // eye; the back faces split into a band and a trim-coloured tip.
  const F = new Vector3(0, 0, s.fz);
  const B = new Vector3(0, 0, -s.bz);
  const T = new Vector3(0, s.ty, 0);
  const D = new Vector3(0, -s.dy, 0);
  const L = new Vector3(-s.sx, 0, 0);
  const R = new Vector3(s.sx, 0, 0);
  const ring = [T, R, D, L];
  for (let i = 0; i < 4; i++) {
    const X = ring[i];
    const Y = ring[(i + 1) % 4];
    addPlate([X, Y, lerp(F, Y, s.cut), lerp(F, X, s.cut)], plateMat);
    addPlate([X, Y, lerp(Y, B, 0.55), lerp(X, B, 0.55)], plateMat);
    addPlate([lerp(X, B, 0.6), lerp(Y, B, 0.6), B], trimMat);
  }

  // Core: dark machinery that glows a little, so light leaks through the gaps.
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1),
    new THREE.MeshStandardMaterial({
      color: 0x12151b, metalness: 0.8, roughness: 0.35, flatShading: true,
      emissive: st.eye, emissiveIntensity: 0.12,
    }));
  ghost.add(core);
  const innerLight = new THREE.PointLight(st.eye, 1.4, 1.6);
  ghost.add(innerLight);

  // Eye: a bezel, the iris lens, and a glass dome that catches reflections.
  const eye = new THREE.Group();
  eye.position.z = 0.5;
  ghost.add(eye);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.055, 12, 40),
    new THREE.MeshStandardMaterial({ color: 0x1b1e25, metalness: 0.9, roughness: 0.3 }));
  eye.add(bezel);
  const iris = new THREE.Mesh(new THREE.CircleGeometry(0.2, 40), new THREE.MeshBasicMaterial({ map: irisTexture(st.eye) }));
  iris.position.z = 0.005;
  eye.add(iris);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.21, 32, 12, 0, Math.PI * 2, 0, 0.75),
    new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.04, transparent: true, opacity: 0.28 }));
  dome.rotation.x = Math.PI / 2;
  dome.position.z = -0.12;
  eye.add(dome);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color: st.eye, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.6, depthWrite: false,
  }));
  glow.scale.setScalar(1.2);
  glow.position.z = 0.12;
  eye.add(glow);
  const eyeLight = new THREE.PointLight(st.eye, 2.2, 3.5);
  eyeLight.position.z = 0.9;
  eye.add(eyeLight);

  const spin = [];
  if (cls === 'titan') {
    // A low crest along the top and armour plates hugging both sides.
    addPlate([
      new Vector3(-0.07, s.ty + 0.06, 0.15), new Vector3(0.07, s.ty + 0.06, 0.15),
      new Vector3(0.07, s.ty * 0.62, -0.85), new Vector3(-0.07, s.ty * 0.62, -0.85),
    ], trimMat, 0.1, 1);
    for (const side of [-1, 1]) {
      const x = side * s.sx;
      addPlate([
        new Vector3(x + side * 0.04, 0.3, 0.12), new Vector3(x - side * 0.28, 0.46, -0.42),
        new Vector3(x - side * 0.28, -0.46, -0.42), new Vector3(x + side * 0.04, -0.3, 0.12),
      ], plateMat, 0.1, 1);
      addPlate([
        new Vector3(x + side * 0.07, 0.12, 0.02), new Vector3(x - side * 0.06, 0.2, -0.22),
        new Vector3(x - side * 0.06, -0.2, -0.22), new Vector3(x + side * 0.07, -0.12, 0.02),
      ], trimMat, 0.05, 1);
    }
  } else if (cls === 'hunter') {
    for (const side of [-1, 1]) {
      addPlate([
        new Vector3(side * s.sx * 0.9, 0.08, -0.15),
        new Vector3(side * s.sx * 0.75, 0.22, -0.75),
        new Vector3(side * s.sx * 1.75, 0.45, -1.45),
      ], trimMat, 0.04, 1);
    }
    addPlate([
      new Vector3(0, s.ty * 0.95, 0.1),
      new Vector3(0.05, s.ty * 0.9, -0.7),
      new Vector3(0, s.ty * 1.6, -1.25),
    ], trimMat, 0.04, 1);
  } else if (cls === 'warlock') {
    const haloMat = new THREE.MeshStandardMaterial({ color: st.trim.color, metalness: 0.95, roughness: 0.22 });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.03, 10, 96), haloMat);
    halo.position.z = -0.35;
    ghost.add(halo);
    const halo2 = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.012, 6, 96),
      new THREE.MeshBasicMaterial({ color: st.eye, transparent: true, opacity: 0.55 }));
    halo2.position.z = -0.38;
    ghost.add(halo2);
    const orbit = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.11), haloMat);
      const a = (i / 3) * Math.PI * 2;
      shard.position.set(Math.cos(a) * 1.5, Math.sin(a) * 1.5, -0.2);
      shard.scale.set(0.7, 1.5, 0.7);
      orbit.add(shard);
    }
    ghost.add(orbit);
    spin.push({ obj: orbit, speed: 0.45 }, { obj: halo2, speed: -0.2 });
  }

  // Motes of Light drifting around the Ghost.
  const moteCount = 36;
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const r = 1.1 + Math.random() * 0.9;
    const a = Math.random() * Math.PI * 2;
    motePos.set([Math.cos(a) * r, (Math.random() - 0.5) * 2.6, Math.sin(a) * r * 0.6 - 0.2], i * 3);
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(motePos, 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({
    color: st.eye, size: 0.05, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  ghost.add(motes);

  ghost.scale.setScalar(cls === 'hunter' ? 0.82 : 0.78);

  // Each Ghost talks on its own rhythm.
  const talkEvery = 5 + Math.random() * 3;
  const talkOffset = Math.random() * talkEvery;
  let nextBlink = 1.5 + Math.random() * 3;
  const tmp = new THREE.Quaternion();

  return {
    group: ghost,
    style: st,
    // t: seconds; look: {x, y} in -1..1; excite: 0..1 (card hovered).
    animate(t, dt, look, excite) {
      ghost.position.y = Math.sin(t * 1.3) * 0.09;
      ghost.rotation.y = st.yaw + Math.sin(t * 0.45) * 0.28 + look.x * 0.5;
      ghost.rotation.x = Math.sin(t * 0.7) * 0.06 - look.y * 0.28;
      ghost.rotation.z = Math.sin(t * 0.9) * 0.05;
      // Talking: the shell pops open and twists, then settles.
      const tp = ((t + talkOffset) % talkEvery) / 1.1;
      const talk = tp < 1 ? Math.sin(Math.PI * tp) ** 2 : 0;
      const open = 0.02 + excite * 0.05;
      for (const p of plates) {
        const k = (Math.sin(t * 2.1 + p.userData.phase) * 0.5 + 0.5) * open + talk * 0.1;
        p.position.copy(p.userData.normal).multiplyScalar(k);
        tmp.setFromAxisAngle(p.userData.axis, talk * 0.18);
        p.quaternion.copy(tmp);
      }
      shell.rotation.z += dt * (0.12 + excite * 1.2 + talk * 1.5) * (cls === 'warlock' ? 1 : 0.4);
      for (const sp of spin) sp.obj.rotation.z += dt * sp.speed * (1 + excite * 2);
      eye.position.x = look.x * 0.05;
      eye.position.y = -look.y * 0.05;
      // Blink: the lens shuts to a slit for a moment.
      nextBlink -= dt;
      let lid = 1;
      if (nextBlink < 0) {
        lid = Math.min(1, Math.abs(nextBlink + 0.07) / 0.07) * 0.9 + 0.1;
        if (nextBlink < -0.14) nextBlink = 2.5 + Math.random() * 4;
      }
      iris.scale.y = lid;
      glow.material.opacity = (0.5 + excite * 0.35 + talk * 0.25 + Math.sin(t * 3) * 0.05) * lid;
      eyeLight.intensity = (2 + excite * 2 + talk * 1.5) * lid;
      innerLight.intensity = 1.2 + talk * 2.5 + excite;
      core.material.emissiveIntensity = 0.1 + talk * 0.35;
      const arr = moteGeo.attributes.position.array;
      for (let i = 0; i < moteCount; i++) {
        arr[i * 3 + 1] += dt * (0.12 + (i % 5) * 0.03);
        if (arr[i * 3 + 1] > 1.4) arr[i * 3 + 1] = -1.4;
      }
      moteGeo.attributes.position.needsUpdate = true;
    },
  };
}

const visible = new Set();
const observer = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) visible.add(e.target);
      else visible.delete(e.target);
    }
  })
  : null;

// Draws a Ghost into `canvas`. `hoverEl` is the element whose hover makes the
// Ghost excited (the card). Returns false when WebGL is not available.
export function mountGhost(canvas, cls, hoverEl = canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  } catch {
    return false;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  // A soft studio room to reflect, so the metal reads as metal.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.7;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  camera.position.set(0, 0.1, 5.4);
  camera.lookAt(0, 0, 0);
  const ghost = makeGhost(cls);
  scene.add(ghost.group);
  scene.add(new THREE.HemisphereLight(0xc8d8ff, 0x1a1c22, 0.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(2, 2.5, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight(ghost.style.rim, 3.4);
  rim.position.set(-2.5, 1.2, -2.5);
  scene.add(rim);

  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(canvas);

  const look = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };
  window.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    target.x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2)));
    target.y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2)));
  }, { passive: true });
  let hovered = false;
  let excite = 0;
  hoverEl.addEventListener('pointerenter', () => { hovered = true; });
  hoverEl.addEventListener('pointerleave', () => { hovered = false; });
  hoverEl.addEventListener('focusin', () => { hovered = true; });
  hoverEl.addEventListener('focusout', () => { hovered = false; });

  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const draw = (t, dt) => {
    look.x += (target.x - look.x) * Math.min(1, dt * 4);
    look.y += (target.y - look.y) * Math.min(1, dt * 4);
    excite += ((hovered ? 1 : 0) - excite) * Math.min(1, dt * 5);
    ghost.animate(t, dt, look, excite);
    renderer.render(scene, camera);
    canvas.dataset.ready = '1';
  };
  if (still) {
    draw(1, 0);
    return true;
  }
  observer?.observe(canvas);
  let last = performance.now();
  const start = last;
  const frame = (now) => {
    if (!canvas.isConnected) {
      renderer.dispose();
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!document.hidden && (!observer || visible.has(canvas))) draw((now - start) / 1000, dt);
    requestAnimationFrame(frame);
  };
  draw(0, 0);
  requestAnimationFrame(frame);
  return true;
}
