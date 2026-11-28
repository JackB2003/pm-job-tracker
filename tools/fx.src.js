// Job Radar 3D effects (three.js). Bundled into public/fx.js by `npm run build` in tools/.
// Scenes: full-page particle field + constellation, a 3D radar in the header, a spinning gold star on the
// top-pick card, plus 3D card tilt. Everything is skipped without WebGL or when the FX toggle is off.
import {
  WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry, BufferAttribute, Float32BufferAttribute, Points, ShaderMaterial,
  PointsMaterial, Color, Vector2, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, CanvasTexture, CylinderGeometry, CircleGeometry,
  TorusGeometry, SphereGeometry, RingGeometry, BoxGeometry, AmbientLight, DirectionalLight, LineSegments, LineBasicMaterial,
  AdditiveBlending, NormalBlending, BackSide, DoubleSide, Shape, ExtrudeGeometry, InstancedMesh, Object3D, PMREMGenerator,
} from 'three';

const root = document.documentElement;
const $ = (id) => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = () => innerWidth < 760 || matchMedia('(pointer: coarse)').matches;
const hasGL = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })();
const isLight = () => root.dataset.theme === 'light';
const px = () => Math.min(devicePixelRatio || 1, 1.5);
const TAU = Math.PI * 2;
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
addEventListener('pointermove', (e) => { mouse.tx = (e.clientX / innerWidth) * 2 - 1; mouse.ty = -((e.clientY / innerHeight) * 2 - 1); }, { passive: true });

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new CanvasTexture(c);
}
function renderer(canvas, opts = {}) {
  const r = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power', ...opts });
  r.setClearColor(0x000000, 0);
  return r;
}
function watchVisible(el, scene) {
  new IntersectionObserver((es) => { scene.visible = es[0].isIntersecting; if (scene.onVisible) scene.onVisible(es[0]); }, { threshold: [0, 0.4] }).observe(el);
}

/* ---------------------------------------------------------------- 1. particle field + constellation */
function makeBackground() {
  const canvas = $('bg'); if (!canvas) return null;
  const r = renderer(canvas, { antialias: false });
  const scene = new Scene();
  const cam = new PerspectiveCamera(60, 1, 0.1, 300); cam.position.z = 30;
  const N = small() ? 700 : 2400;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), siz = new Float32Array(N), ph = new Float32Array(N);
  const pal = [0x38e8ff, 0x7c8cff, 0xff5fb0, 0xffc247].map((c) => new Color(c));
  for (let i = 0; i < N; i++) {
    pos.set([rnd(-65, 65), rnd(-45, 45), rnd(-70, 10)], i * 3);
    const p = Math.random(), c = pal[p < 0.45 ? 0 : p < 0.75 ? 1 : p < 0.93 ? 2 : 3];
    col.set([c.r, c.g, c.b], i * 3);
    siz[i] = 0.6 + Math.pow(Math.random(), 3) * 2.6; ph[i] = rnd(0, TAU);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('aColor', new BufferAttribute(col, 3));
  g.setAttribute('aSize', new BufferAttribute(siz, 1)); g.setAttribute('aPhase', new BufferAttribute(ph, 1));
  const mat = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: px() }, uWave: { value: 9 }, uLight: { value: 0 }, uMouse: { value: new Vector2() } },
    vertexShader: `attribute float aSize; attribute float aPhase; attribute vec3 aColor; varying vec3 vC; varying float vA;
      uniform float uTime, uPx, uWave; uniform vec2 uMouse;
      void main(){ vec3 p = position; p.y += sin(uTime*.25 + aPhase)*1.2; p.x += cos(uTime*.2 + aPhase*1.3)*.8;
        vec2 m = uMouse*vec2(55.,36.); vec2 d = p.xy - m; float md = length(d); p.xy += normalize(d + 1e-4)*smoothstep(14.,0.,md)*5.;
        float rr = length(p.xy); float w = uWave*90.; p.z += exp(-pow((rr - w)/7., 2.))*10.*step(uWave, 1.5);
        vec4 mv = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv; gl_PointSize = aSize*uPx*(220./-mv.z);
        vC = aColor; vA = .55 + .45*sin(uTime*1.2 + aPhase*3.); }`,
    fragmentShader: `varying vec3 vC; varying float vA; uniform float uLight;
      void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, 0., d); a *= a;
        gl_FragColor = vec4(vC*(1. - .5*uLight), a*vA*(.95 - .4*uLight)); }`,
  });
  const group = new Group(); scene.add(group);
  group.add(new Points(g, mat));
  // constellation: bright nodes joined by faint lines
  const M = small() ? 40 : 110, nodes = [];
  for (let i = 0; i < M; i++) nodes.push([rnd(-60, 60), rnd(-38, 38), rnd(-45, 0)]);
  const lp = [];
  for (let i = 0; i < M; i++) for (let j = i + 1; j < M; j++) {
    const d = Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1], nodes[i][2] - nodes[j][2]);
    if (d < 16) lp.push(...nodes[i], ...nodes[j]);
  }
  const lg = new BufferGeometry(); lg.setAttribute('position', new Float32BufferAttribute(lp, 3));
  const lines = new LineSegments(lg, new LineBasicMaterial({ color: 0x7c8cff, transparent: true, opacity: 0.12, depthWrite: false, blending: AdditiveBlending }));
  const ng = new BufferGeometry(); ng.setAttribute('position', new Float32BufferAttribute(nodes.flat(), 3));
  const dots = new Points(ng, new PointsMaterial({ size: 1.6, map: dotTexture(), color: 0x9fe8ff, transparent: true, opacity: 0.9, depthWrite: false, blending: AdditiveBlending }));
  group.add(lines, dots);
  // shooting stars
  const stars = [0, 1, 2].map(() => {
    const m = new Mesh(new PlaneGeometry(8, 0.08), new MeshBasicMaterial({ color: 0xbff4ff, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending }));
    scene.add(m); return { m, t: rnd(1, 6), life: 0, vx: 0, vy: 0 };
  });

  const s = {
    visible: true, light: null,
    resize() { r.setPixelRatio(px()); r.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); mat.uniforms.uPx.value = px(); },
    wave() { mat.uniforms.uWave.value = 0; },
    update(t, dt) {
      const u = mat.uniforms; u.uTime.value = t; u.uMouse.value.set(mouse.x, mouse.y);
      if (u.uWave.value < 2) u.uWave.value += dt * 0.7;
      const L = isLight(); u.uLight.value = L ? 1 : 0;
      if (s.light !== L) { s.light = L; mat.blending = L ? NormalBlending : AdditiveBlending; lines.material.blending = mat.blending; dots.material.blending = mat.blending; lines.material.color.set(L ? 0x4a5bf0 : 0x7c8cff); dots.material.color.set(L ? 0x4a5bf0 : 0x9fe8ff); mat.needsUpdate = true; }
      group.rotation.y = Math.sin(t * 0.05) * 0.18 + mouse.x * 0.06; group.rotation.x = mouse.y * 0.04;
      cam.position.y = -scrollY * 0.014; cam.position.x = mouse.x * 2; cam.lookAt(0, cam.position.y, 0);
      for (const st of stars) {
        st.t -= dt;
        if (st.life <= 0 && st.t <= 0 && !L) { st.life = 1.1; st.t = rnd(3, 8); st.m.position.set(rnd(-45, 0), cam.position.y + rnd(5, 28), rnd(-30, -5)); st.vx = rnd(55, 80); st.vy = -rnd(18, 32); st.m.rotation.z = Math.atan2(st.vy, st.vx); }
        if (st.life > 0) { st.life -= dt; st.m.position.x += st.vx * dt; st.m.position.y += st.vy * dt; st.m.material.opacity = Math.max(0, Math.sin(Math.min(1, st.life / 1.1) * Math.PI)) * 0.85; }
        else st.m.material.opacity = 0;
      }
      r.render(scene, cam);
    },
  };
  s.resize(); addEventListener('resize', s.resize);
  return s;
}

/* ---------------------------------------------------------------- 2. header radar */
function makeRadar() {
  const canvas = $('radar'); if (!canvas) return null;
  const r = renderer(canvas);
  const scene = new Scene();
  const cam = new PerspectiveCamera(32, 1.5, 0.1, 100);
  const R = 4;
  scene.add(new AmbientLight(0x9fb4ff, 0.9)); const sun = new DirectionalLight(0xffffff, 1.2); sun.position.set(4, 8, 5); scene.add(sun);
  const rig = new Group(); scene.add(rig);
  const base = new Mesh(new CylinderGeometry(R + 0.25, R + 0.45, 0.4, 72), new MeshStandardMaterial({ color: 0x0b1226, metalness: 0.6, roughness: 0.45 }));
  base.position.y = -0.26; rig.add(base);
  const discMat = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { uSweep: { value: 0 }, uLight: { value: 0 } },
    vertexShader: `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 vP; uniform float uSweep, uLight; const float R = 4.0;
      void main(){ float len = length(vP); if(len > R) discard;
        float ring = 0.; for(int k=1;k<=4;k++) ring += smoothstep(.035, 0., abs(len - float(k)));
        float cross = (smoothstep(.02, 0., abs(vP.x)) + smoothstep(.02, 0., abs(vP.y)))*.6;
        float a = atan(vP.y, vP.x); float diff = mod(uSweep - a, 6.2831853);
        float trail = exp(-diff*1.5); float beam = smoothstep(.05, 0., diff);
        vec3 c = mix(vec3(.05,.9,.85), vec3(.35,1.,.6), trail); c = mix(c, vec3(0.,.45,.5), uLight);
        float al = .10 + ring*.55 + cross*.28 + trail*.5 + beam*.9; al *= (1. - smoothstep(R-.15, R, len)*.5);
        gl_FragColor = vec4(c, clamp(al, 0., 1.)); }`,
  });
  const disc = new Mesh(new CircleGeometry(R, 96).rotateX(-Math.PI / 2), discMat); disc.position.y = 0.01; rig.add(disc);
  const rim = new Mesh(new TorusGeometry(R, 0.05, 12, 96).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: 0x38e8ff })); rig.add(rim);
  const arm = new Group(); rig.add(arm);
  const bar = new Mesh(new BoxGeometry(R, 0.05, 0.05), new MeshBasicMaterial({ color: 0x7dffd0 })); bar.position.set(R / 2, 0.08, 0); arm.add(bar);
  const tip = new Mesh(new SphereGeometry(0.12, 16, 16), new MeshBasicMaterial({ color: 0xffffff })); tip.position.set(R, 0.08, 0); arm.add(tip);
  const hub = new Mesh(new CylinderGeometry(0.22, 0.28, 0.3, 24), new MeshStandardMaterial({ color: 0x1b2a55, metalness: 0.7, roughness: 0.3 })); hub.position.y = 0.12; rig.add(hub);

  const blips = new Group(); rig.add(blips);
  const geo = new SphereGeometry(1, 14, 14), ringGeo = new RingGeometry(0.9, 1, 28);
  let list = [], born = 0, sweepNow = 0;
  const pr = new Group();
  function build(detail) {
    blips.children.slice().forEach((c) => { blips.remove(c); c.traverse?.((o) => o.material && o.material.dispose()); });
    list = []; born = performance.now() / 1000;
    const jobs = (detail.jobs || []).slice().sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 60);
    jobs.forEach((j, i) => {
      const tier = j.id === detail.topId ? 'top' : j.score >= 70 ? 'rec' : 'low';
      const col = tier === 'top' ? 0xffc247 : tier === 'rec' ? 0x2ee6a6 : 0x6aa6ff;
      const h = ((j.id * 2654435761) >>> 0) / 4294967296, ang = h * TAU;
      const sc = j.score == null ? 30 : j.score, rad = (0.14 + (1 - sc / 100) * 0.78 * (0.85 + ((j.id * 40503) % 100) / 700)) * R;
      const m = new Mesh(geo, new MeshBasicMaterial({ color: col, transparent: true, opacity: 0 }));
      m.position.set(Math.cos(ang) * rad, 0.14, Math.sin(ang) * rad);
      const size = tier === 'top' ? 0.2 : tier === 'rec' ? 0.14 : 0.085;
      const grp = new Group(); grp.add(m);
      const ping = new Mesh(ringGeo, new MeshBasicMaterial({ color: col, transparent: true, opacity: 0, side: DoubleSide, depthWrite: false }));
      ping.rotation.x = -Math.PI / 2; ping.position.copy(m.position); ping.position.y = 0.05; grp.add(ping);
      let beam = null;
      if (tier === 'top') {
        beam = new Mesh(new CylinderGeometry(0.03, 0.12, 2.4, 12, 1, true), new MeshBasicMaterial({ color: 0xffc247, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false }));
        beam.position.set(m.position.x, 1.25, m.position.z); grp.add(beam);
      }
      blips.add(grp);
      list.push({ m, ping, beam, ang, size, tier, isNew: j.run_id === detail.latestRunId, delay: i * 0.035 });
    });
    const cap = $('radar-cap');
    if (cap) cap.textContent = `${(detail.jobs || []).length} blips · ${(detail.jobs || []).filter((j) => j.score >= 70).length} recommended`;
  }
  const s = {
    visible: true, build,
    resize() { const w = canvas.clientWidth || 320, h = canvas.clientHeight || 210; r.setPixelRatio(px()); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
      const k = w < 260 ? 1.15 : 1; cam.position.set(0, 9.4 * k, 11 * k); cam.lookAt(0, -0.2, 0); },
    update(t) {
      const L = isLight(); discMat.uniforms.uLight.value = L ? 1 : 0;
      sweepNow = (t * 1.15) % TAU; discMat.uniforms.uSweep.value = sweepNow; arm.rotation.y = -sweepNow;
      rig.rotation.y = Math.sin(t * 0.18) * 0.28 + mouse.x * 0.4; rig.rotation.x = mouse.y * 0.1;
      const age = performance.now() / 1000 - born;
      for (const b of list) {
        const appear = Math.min(1, Math.max(0, (age - b.delay) / 0.5)), pop = 1 - Math.pow(1 - appear, 3);
        const diff = ((sweepNow - b.ang) % TAU + TAU) % TAU, glow = Math.exp(-diff * 1.3);
        const sc = b.size * pop * (1 + glow * 1.5) * (b.tier === 'top' ? 1 + Math.sin(t * 4) * 0.12 : 1);
        b.m.scale.setScalar(Math.max(0.0001, sc)); b.m.material.opacity = pop * (0.4 + 0.6 * glow);
        if (b.isNew || b.tier === 'top') { const ph = (t * 0.7 + b.ang) % 1; b.ping.scale.setScalar(0.15 + ph * (b.tier === 'top' ? 1.1 : 0.7)); b.ping.material.opacity = pop * (1 - ph) * 0.8; }
        if (b.beam) { b.beam.material.opacity = (0.25 + 0.2 * Math.sin(t * 3)) * pop; b.beam.rotation.y = t; }
      }
      r.render(scene, cam);
    },
  };
  s.resize(); addEventListener('resize', s.resize); watchVisible(canvas, s);
  return s;
}

/* ---------------------------------------------------------------- 3. spinning gold star + confetti */
function makeStar() {
  const canvas = document.createElement('canvas'); canvas.className = 'star3d fx-canvas'; canvas.setAttribute('aria-hidden', 'true');
  const r = renderer(canvas);
  const scene = new Scene(); const cam = new PerspectiveCamera(35, 1, 0.1, 50); cam.position.z = 8;
  // studio environment so the gold has something to reflect
  const envScene = new Scene();
  envScene.add(new Mesh(new SphereGeometry(20, 24, 24), new ShaderMaterial({ side: BackSide, vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y*.5 + .5; gl_FragColor = vec4(mix(vec3(.08,.1,.22), vec3(.85,.92,1.), h), 1.); }` })));
  [[0xffffff, 10, 8, 6], [0xff5fb0, -12, 3, 4], [0x38e8ff, 8, -4, -10], [0xfff1c2, -6, 10, -6]].forEach(([c, x, y, z]) => {
    const m = new Mesh(new BoxGeometry(6, 6, 1), new MeshBasicMaterial({ color: c })); m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m);
  });
  const pm = new PMREMGenerator(r); scene.environment = pm.fromScene(envScene, 0.04).texture; pm.dispose();

  const sh = new Shape(); const pts = 5, ro = 1.15, ri = 0.52;
  for (let i = 0; i < pts * 2; i++) { const rr = i % 2 ? ri : ro, a = (i / (pts * 2)) * TAU + Math.PI / 2; i ? sh.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : sh.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  sh.closePath();
  const geo = new ExtrudeGeometry(sh, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.13, bevelSize: 0.1, bevelSegments: 5, curveSegments: 4 }); geo.center();
  const star = new Mesh(geo, new MeshStandardMaterial({ color: 0xffc247, metalness: 1, roughness: 0.2, envMapIntensity: 1.35 })); scene.add(star);
  const key = new DirectionalLight(0xffffff, 1.4); key.position.set(3, 4, 6); scene.add(key); scene.add(new AmbientLight(0xffffff, 0.35));
  const halo = new Mesh(new TorusGeometry(1.75, 0.018, 8, 90), new MeshBasicMaterial({ color: 0xffc247, transparent: true, opacity: 0.7 })); scene.add(halo);
  const halo2 = new Mesh(new TorusGeometry(2.1, 0.01, 8, 90), new MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.5 })); halo2.rotation.x = 1.1; scene.add(halo2);
  const sp = new Float32Array(90 * 3); for (let i = 0; i < 90; i++) { const a = rnd(0, TAU), rr = rnd(1.5, 2.4); sp.set([Math.cos(a) * rr, rnd(-1.2, 1.2), Math.sin(a) * rr], i * 3); }
  const sg = new BufferGeometry(); sg.setAttribute('position', new BufferAttribute(sp, 3));
  const sparkles = new Points(sg, new PointsMaterial({ size: 0.12, map: dotTexture(), color: 0xfff1c2, transparent: true, opacity: 0.9, depthWrite: false, blending: AdditiveBlending })); scene.add(sparkles);

  // confetti burst
  const COUNT = 110, conf = new InstancedMesh(new BoxGeometry(0.11, 0.2, 0.02), new MeshBasicMaterial({ side: DoubleSide }), COUNT);
  conf.frustumCulled = false; const cols = [0xffc247, 0xff5fb0, 0x38e8ff, 0xffffff, 0x7c8cff].map((c) => new Color(c));
  const parts = Array.from({ length: COUNT }, (_, i) => { conf.setColorAt(i, cols[i % 5]); return { p: new Object3D(), v: [0, 0, 0], w: [0, 0, 0] }; });
  conf.instanceColor.needsUpdate = true; conf.visible = false; scene.add(conf);
  let burstAt = -99, hover = false, spin = 0;
  const dummy = new Object3D();
  function burst(t) {
    burstAt = t; conf.visible = true;
    for (const q of parts) { q.p.position.set(0, 0, 0); const a = rnd(0, TAU), up = rnd(2, 6.5), sp = rnd(1.5, 4.5); q.v = [Math.cos(a) * sp, up, Math.sin(a) * sp * 0.6]; q.w = [rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)]; q.p.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6)); }
  }
  canvas.addEventListener('pointerenter', () => (hover = true)); canvas.addEventListener('pointerleave', () => (hover = false));
  canvas.addEventListener('click', () => burst(performance.now() / 1000));
  let lastT = 0, seen = false;
  const s = {
    visible: false, burst: () => burst(performance.now() / 1000), reset() { seen = false; },
    resize() { r.setPixelRatio(px()); r.setSize(canvas.clientWidth || 200, canvas.clientHeight || 200, false); },
    onVisible(e) { if (e.isIntersecting && e.intersectionRatio >= 0.4 && !seen) { seen = true; s.burst(); } },
    update(t) {
      const dt = Math.min(0.05, t - lastT || 0.016); lastT = t;
      spin += dt * (hover ? 4.2 : 1.1); star.rotation.y = spin; star.rotation.x = Math.sin(t * 0.8) * 0.2; star.position.y = Math.sin(t * 1.6) * 0.08;
      halo.rotation.z = t * 0.4; halo.rotation.x = Math.sin(t * 0.5) * 0.4; halo2.rotation.z = -t * 0.3; sparkles.rotation.y = t * 0.35;
      sparkles.material.opacity = 0.6 + 0.4 * Math.sin(t * 5);
      const age = t - burstAt;
      if (conf.visible) {
        if (age > 2.6) conf.visible = false;
        else parts.forEach((q, i) => { q.v[1] -= 9 * dt; q.v[0] *= 0.99; q.p.position.x += q.v[0] * dt; q.p.position.y += q.v[1] * dt; q.p.position.z += q.v[2] * dt;
          q.p.rotation.x += q.w[0] * dt; q.p.rotation.y += q.w[1] * dt; q.p.rotation.z += q.w[2] * dt;
          dummy.position.copy(q.p.position); dummy.rotation.copy(q.p.rotation); dummy.scale.setScalar(Math.max(0, Math.min(1, (2.6 - age) / 0.6))); dummy.updateMatrix(); conf.setMatrixAt(i, dummy.matrix); });
        conf.instanceMatrix.needsUpdate = true;
      }
      r.render(scene, cam);
    },
  };
  watchVisible(canvas, s); canvas.classList.add('star3d');
  return Object.assign(s, { canvas });
}

/* ---------------------------------------------------------------- 4. 3D card tilt (DOM) */
function initTilt() {
  if (small()) return;
  let frame = 0, target = null, ev = null;
  const apply = () => {
    frame = 0; if (!target || !ev) return;
    const b = target.getBoundingClientRect(), x = (ev.clientX - b.left) / b.width, y = (ev.clientY - b.top) / b.height;
    const k = target.classList.contains('topcard') ? 4 : 9;
    target.style.setProperty('--ry', `${((x - 0.5) * k).toFixed(2)}deg`); target.style.setProperty('--rx', `${(-(y - 0.5) * k).toFixed(2)}deg`);
    target.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`); target.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`);
  };
  document.addEventListener('pointermove', (e) => {
    if (!root.classList.contains('fx-on') || e.pointerType === 'touch') return;
    const c = e.target.closest && e.target.closest('.card, .topcard'); if (!c) return;
    target = c; ev = e; if (!frame) frame = requestAnimationFrame(apply);
  }, { passive: true });
  document.addEventListener('pointerout', (e) => {
    const c = e.target.closest && e.target.closest('.card, .topcard');
    if (c && !c.contains(e.relatedTarget)) { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); }
  });
}

/* ---------------------------------------------------------------- controller */
const scenes = [];
let bg = null, radar = null, star = null, on = false, raf = 0, built = false, lastT = 0, lastDetail = null;

function mountStar(detail) {
  if (!star) return;
  const slot = document.querySelector('.star-slot');
  if (!slot) { star.canvas.remove(); star.visible = false; return; }
  if (star.canvas.parentNode !== slot) { slot.append(star.canvas); star.resize(); }
  if (star.topId !== detail.topId) { star.topId = detail.topId; star.reset(); }
}
function loop(ms) {
  if (!on || document.hidden) { raf = 0; return; }
  const t = ms / 1000, dt = Math.min(0.05, t - lastT || 0.016); lastT = t;
  mouse.x += (mouse.tx - mouse.x) * 0.06; mouse.y += (mouse.ty - mouse.y) * 0.06;
  for (const s of scenes) if (s.visible) s.update(t, dt);
  raf = requestAnimationFrame(loop);
}
function build() {
  if (built) return true;
  try {
    bg = makeBackground(); radar = makeRadar(); star = makeStar();
    [bg, radar, star].forEach((s) => s && scenes.push(s));
    built = true;
    if (lastDetail) { radar && radar.build(lastDetail); mountStar(lastDetail); }
    return true;
  } catch (e) { console.warn('3D effects unavailable:', e); return false; }
}
function setOn(v, save = true) {
  if (v && !build()) v = false;
  on = v; root.classList.toggle('fx-on', v);
  const b = $('fx'); if (b) { b.setAttribute('aria-pressed', String(v)); b.title = v ? 'Turn 3D effects off' : 'Turn 3D effects on'; }
  if (save) localStorage.setItem('jr-fx', v ? 'on' : 'off');
  if (v) { radar && radar.resize(); star && star.resize(); if (!raf) raf = requestAnimationFrame(loop); }
}

document.addEventListener('jr:render', (e) => { lastDetail = e.detail; if (!built) return; radar && radar.build(e.detail); mountStar(e.detail); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && on && !raf) raf = requestAnimationFrame(loop); });
$('theme') && $('theme').addEventListener('click', () => bg && bg.wave());
initTilt();
const fxBtn = $('fx');
if (!hasGL) { fxBtn && (fxBtn.hidden = true); }
else {
  fxBtn && fxBtn.addEventListener('click', () => setOn(!on));
  const pref = localStorage.getItem('jr-fx');
  setOn(pref ? pref === 'on' && !reduce : !reduce, false);
  if (window.__jrDetail) document.dispatchEvent(new CustomEvent('jr:render', { detail: window.__jrDetail }));
}
