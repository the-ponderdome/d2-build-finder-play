// A floating 3D Ghost for each class card on the class hub, made in code
// with three.js (no Bungie models). Each class gets its own shell:
//   titan   heavy gunmetal plates, a red crest and side guards, amber eye
//   hunter  sleek navy shell swept back into a long spike, teal fins
//   warlock round ivory and gold shell, a halo and orbiting shards
// mountGhost(canvas, cls) draws into the canvas until it is removed; it only
// animates while the canvas is on screen and the tab is visible.

import * as THREE from './vendor/three.min.js';

const { Vector3 } = THREE;

const STYLES = {
  titan: {
    shape: { fz: 0.95, bz: 1.05, ty: 0.95, dy: 0.85, sx: 1.12, thick: 0.15, inset: 0.9, cut: 0.46 },
    plate: { color: 0x6d7380, metalness: 0.65, roughness: 0.38 },
    trim: { color: 0xd2482b, metalness: 0.55, roughness: 0.4 },
    eye: 0xffb347, rim: 0xff6a3d, yaw: -0.32,
  },
  hunter: {
    shape: { fz: 0.9, bz: 1.95, ty: 0.78, dy: 0.7, sx: 0.86, thick: 0.08, inset: 0.86, cut: 0.42 },
    plate: { color: 0x2b3d57, metalness: 0.6, roughness: 0.32 },
    trim: { color: 0x36c3d9, metalness: 0.5, roughness: 0.3 },
    eye: 0x7fe9ff, rim: 0x3fd6ff, yaw: -0.38,
  },
  warlock: {
    shape: { fz: 0.95, bz: 1.2, ty: 1.0, dy: 0.95, sx: 1.0, thick: 0.09, inset: 0.82, cut: 0.44 },
    plate: { color: 0xeae1c9, metalness: 0.25, roughness: 0.48 },
    trim: { color: 0xe2b04a, metalness: 0.85, roughness: 0.28 },
    eye: 0xfff1b0, rim: 0xffd36b, yaw: 0.36,
  },
};

const lerp = (a, b, t) => a.clone().add(b.clone().sub(a).multiplyScalar(t));

// One shell plate: the polygon shrunk toward its middle (so plates have gaps)
// and given a thickness inward.
function plateGeometry(points, thick, inset) {
  const c = points.reduce((s, p) => s.add(p), new Vector3()).multiplyScalar(1 / points.length);
  const n = c.clone().normalize();
  const outer = points.map((p) => lerp(c, p, inset));
  const inner = outer.map((p) => p.clone().addScaledVector(n, -thick));
  const pos = [];
  const tri = (a, b, d) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
  for (let i = 1; i < outer.length - 1; i++) {
    tri(outer[0], outer[i], outer[i + 1]);
    tri(inner[0], inner[i + 1], inner[i]);
  }
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    tri(outer[i], inner[i], inner[j]);
    tri(outer[i], inner[j], outer[j]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return { geo, normal: n };
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeGhost(cls) {
  const st = STYLES[cls] || STYLES.titan;
  const s = st.shape;
  const ghost = new THREE.Group();
  const shell = new THREE.Group();
  ghost.add(shell);
  const mat = (m) => new THREE.MeshStandardMaterial({ ...m, flatShading: true, side: THREE.DoubleSide });
  const plateMat = mat(st.plate);
  const trimMat = mat(st.trim);
  const plates = [];
  const addPlate = (points, material, thick = s.thick, inset = s.inset) => {
    const { geo, normal } = plateGeometry(points, thick, inset);
    const mesh = new THREE.Mesh(geo, material);
    mesh.userData.normal = normal;
    mesh.userData.phase = plates.length * 0.9;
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

  // Core and eye.
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0x15181f, metalness: 0.7, roughness: 0.45 }));
  ghost.add(core);
  const eye = new THREE.Group();
  eye.position.z = 0.47;
  ghost.add(eye);
  eye.add(new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.045, 10, 32), trimMat));
  const iris = new THREE.Mesh(new THREE.CircleGeometry(0.17, 32), new THREE.MeshBasicMaterial({ color: st.eye }));
  iris.position.z = 0.01;
  eye.add(iris);
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.065, 24), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  pupil.position.z = 0.02;
  eye.add(pupil);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color: st.eye, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.6, depthWrite: false,
  }));
  glow.scale.setScalar(1.3);
  glow.position.z = 0.1;
  eye.add(glow);
  const eyeLight = new THREE.PointLight(st.eye, 2.2, 3.5);
  eyeLight.position.z = 0.9;
  eye.add(eyeLight);

  const spin = [];
  if (cls === 'titan') {
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 1.25), trimMat);
    crest.position.set(0, s.ty - 0.02, -0.12);
    shell.add(crest);
    for (const side of [-1, 1]) {
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.7), plateMat);
      guard.position.set(side * (s.sx - 0.02), 0, -0.1);
      guard.rotation.z = side * 0.12;
      shell.add(guard);
      const stud = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.3), trimMat);
      stud.position.set(side * (s.sx + 0.02), 0.12, 0.05);
      shell.add(stud);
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
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.028, 8, 96), trimMat);
    halo.position.z = -0.35;
    ghost.add(halo);
    const halo2 = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.012, 6, 96),
      new THREE.MeshBasicMaterial({ color: st.eye, transparent: true, opacity: 0.55 }));
    halo2.position.z = -0.38;
    ghost.add(halo2);
    const orbit = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.11), trimMat);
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

  return {
    group: ghost,
    style: st,
    // t: seconds; look: {x, y} in -1..1; excite: 0..1 (card hovered).
    animate(t, dt, look, excite) {
      ghost.position.y = Math.sin(t * 1.3) * 0.09;
      ghost.rotation.y = st.yaw + Math.sin(t * 0.45) * 0.28 + look.x * 0.45;
      ghost.rotation.x = Math.sin(t * 0.7) * 0.06 - look.y * 0.25;
      ghost.rotation.z = Math.sin(t * 0.9) * 0.05;
      const open = 0.025 + excite * 0.06;
      for (const p of plates) {
        const k = (Math.sin(t * 2.1 + p.userData.phase) * 0.5 + 0.5) * open;
        p.position.copy(p.userData.normal).multiplyScalar(k);
      }
      shell.rotation.z += dt * (0.15 + excite * 1.4) * (cls === 'warlock' ? 1 : 0.35);
      for (const sp of spin) sp.obj.rotation.z += dt * sp.speed * (1 + excite * 2);
      eye.position.x = look.x * 0.05;
      eye.position.y = -look.y * 0.05;
      glow.material.opacity = 0.5 + excite * 0.35 + Math.sin(t * 3) * 0.05;
      eyeLight.intensity = 2 + excite * 2;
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
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  camera.position.set(0, 0.1, 5.4);
  camera.lookAt(0, 0, 0);
  const ghost = makeGhost(cls);
  scene.add(ghost.group);
  scene.add(new THREE.HemisphereLight(0xc8d8ff, 0x1a1c22, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2, 2.5, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight(ghost.style.rim, 3.2);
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
