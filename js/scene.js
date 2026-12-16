// One particle field that morphs into a data-driven shape for each chapter.
import * as THREE from 'three';

export const PROFILE_COLORS = ['#c6ff3d', '#ff5a5f', '#3de0ff', '#ffb84d', '#8f7bff', '#ff7ad9', '#7dffb2', '#ffd23d'];
const C = {
  lime: new THREE.Color('#c6ff3d'), coral: new THREE.Color('#ff5a5f'), violet: new THREE.Color('#8f7bff'),
  cyan: new THREE.Color('#3de0ff'), amber: new THREE.Color('#ffb84d'), ink: new THREE.Color('#f2efe8'),
};
const MONTH_RAMP = [C.violet, C.cyan, C.lime, C.amber, C.coral, C.violet];
const N = 22000;           // enough particles for a ~150×150 picture
const DIM = Math.sqrt(9000 / N); // keep the glowing shapes as bright as they were with fewer particles
const TAU = Math.PI * 2;

function mulberry(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const tmp = new THREE.Color();
function ramp(stops, x) {
  x = Math.min(0.9999, Math.max(0, x)) * (stops.length - 1);
  const i = Math.floor(x);
  return tmp.copy(stops[i]).lerp(stops[i + 1], x - i);
}

export function createScene(canvas, { onLabels, onMarkers } = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x0b0a10, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
  camera.position.set(0, 0.4, 9.5);

  const root = new THREE.Group();     // slides sideways per chapter
  const spinner = new THREE.Group();  // slow rotation
  root.add(spinner); scene.add(root);

  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const tp = new Float32Array(N * 3), tc = new Float32Array(N * 3);
  const sizes = new Float32Array(N), seeds = new Float32Array(N);
  const r0 = mulberry(7);
  for (let i = 0; i < N; i++) {
    sizes[i] = (0.6 + Math.pow(r0(), 3) * 2.2) * .9;
    seeds[i] = r0();
    // start as a far scattered cloud so the first shape "assembles"
    pos[i * 3] = (r0() - .5) * 30; pos[i * 3 + 1] = (r0() - .5) * 30; pos[i * 3 + 2] = (r0() - .5) * 30;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPixel: { value: renderer.getPixelRatio() }, uFade: { value: 1 }, uPic: { value: 0 }, uNormal: { value: 0 }, uMouse: { value: new THREE.Vector3(99, 99, 0) }, uMouseVel: { value: new THREE.Vector2() }, uHover: { value: 0 }, uDim: { value: DIM }, uCell: { value: .04 }, uViewH: { value: 900 } },
    vertexShader: `
      uniform float uTime; uniform float uPixel; uniform float uPic; uniform float uCell; uniform float uViewH;
      uniform vec3 uMouse; uniform vec2 uMouseVel; uniform float uHover; uniform float uDim;
      attribute vec3 aColor; attribute float aSize; attribute float aSeed;
      varying vec3 vColor; varying float vA;
      void main() {
        vec3 p = position;
        p += 0.035 * (1. - uPic * .97) * vec3(sin(uTime * .9 + aSeed * 40.), cos(uTime * .7 + aSeed * 23.), sin(uTime * .8 + aSeed * 11.));
        // drag the cursor through a picture: particles part around it and get swept along with it
        vec2 dm = p.xy - uMouse.xy;
        float dist = length(dm);
        float f = uPic * uHover * smoothstep(.7, 0., dist);
        p.xy += (dm / max(dist, .001)) * f * f * .45 + uMouseVel * f * .3;
        p.z += f * (.35 + .25 * sin(aSeed * 50.));
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        // picture mode: every dot is exactly one grid cell wide (plus a little overlap) so the image reads cleanly
        float cellPx = uCell * projectionMatrix[1][1] * uViewH * .5 / -mv.z * 1.6;
        gl_PointSize = mix(aSize * uPixel * (22. / -mv.z), cellPx, uPic);
        vColor = aColor * mix(uDim, 1., uPic);
        float glow = smoothstep(26., 5., -mv.z) * (0.75 + 0.25 * sin(uTime * 2. + aSeed * 60.));
        vA = mix(glow, 1., uPic);
      }`,
    fragmentShader: `
      uniform float uFade; uniform float uPic; uniform float uNormal; varying vec3 vColor; varying float vA;
      void main() {
        float d = length(gl_PointCoord - .5);
        float a = smoothstep(.5, 0., d);
        a = a * a * 1.6 + smoothstep(.12, 0., d) * .8;
        if (uNormal > .5) {
          // solid dots with true colors (picture mode)
          float al = mix(min(a, 1.), smoothstep(.5, .36, d), uPic);
          if (al < .01) discard;
          gl_FragColor = vec4(vColor * vA * uFade, al);
        } else {
          gl_FragColor = vec4(vColor * a * vA * uFade, 1.);
        }
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  spinner.add(points);

  // Artist orbs (galaxy chapter)
  const orbGroup = new THREE.Group(); spinner.add(orbGroup);
  const haloTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(.25, 'rgba(255,255,255,.35)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  let orbs = [], orbOpacity = 0, orbTarget = 0;
  let markers = []; // galaxy race: where each player's star is, for the name tags

  const state = { targetX: 0, targetY: 0, spin: 'y', mouseX: 0, mouseY: 0 };

  function put(i, x, y, z, c, k = 1) {
    tp[i * 3] = x; tp[i * 3 + 1] = y; tp[i * 3 + 2] = z;
    tc[i * 3] = c.r * k; tc[i * 3 + 1] = c.g * k; tc[i * 3 + 2] = c.b * k;
  }
  function tilt(i, ang) {
    const y = tp[i * 3 + 1], z = tp[i * 3 + 2], c = Math.cos(ang), s = Math.sin(ang);
    tp[i * 3 + 1] = y * c - z * s; tp[i * 3 + 2] = y * s + z * c;
  }

  const shapes = {
    sphere() {
      const r = mulberry(1);
      for (let i = 0; i < N; i++) {
        const phi = Math.acos(1 - 2 * (i + .5) / N), th = Math.PI * (1 + Math.sqrt(5)) * i;
        const rad = 2.7 + (r() - .5) * .18;
        const x = Math.cos(th) * Math.sin(phi) * rad, y = Math.cos(phi) * rad, z = Math.sin(th) * Math.sin(phi) * rad;
        const c = r() < .06 ? C.coral : ramp([C.violet, C.cyan, C.lime], (y / rad + 1) / 2);
        put(i, x, y, z, c, .55 + r() * .45);
      }
      return { spin: 'y' };
    },
    vinyl() {
      const r = mulberry(2);
      for (let i = 0; i < N; i++) {
        let rad, c, k;
        const a = r() * TAU;
        if (i < N * .07) { rad = .25 + r() * .6; c = C.coral; k = .8; }
        else {
          rad = .95 + Math.floor(r() * 38) / 38 * 2.7 + r() * .025;
          const shine = Math.max(0, 1 - Math.abs(((a + 5.6) % TAU) - 1) * 2.2);
          c = shine > 0 ? tmp.copy(C.ink).lerp(C.lime, .5) : C.ink; k = .22 + shine * .7 + r() * .1;
        }
        put(i, Math.cos(a) * rad, (r() - .5) * .03, Math.sin(a) * rad, c, k);
        tilt(i, 1.05);
      }
      return { spin: 'y' };
    },
    spiral(s) {
      const r = mulberry(3), days = s?.days || Array(366).fill(1), max = Math.max(1, ...days);
      for (let i = 0; i < N; i++) {
        const d = Math.floor(r() * 366);
        const a = d / 366 * TAU * 1.6 - Math.PI / 2, rad = 1.1 + d / 366 * 2.5;
        const h = days[d] / max * 2.4;
        const y = -1 + r() * h;
        const c = ramp(MONTH_RAMP, d / 366);
        put(i, Math.cos(a) * rad + (r() - .5) * .06, y, Math.sin(a) * rad + (r() - .5) * .06, c, days[d] ? .45 + .55 * (y + 1) / 2.4 + .1 : .12);
        tilt(i, .4);
      }
      return { spin: 'y' };
    },
    clock(s) {
      const r = mulberry(4), hours = s?.hours || Array(24).fill(1), max = Math.max(1, ...hours);
      for (let i = 0; i < N; i++) {
        const a = r() * TAU;
        if (i < N * .06) { put(i, Math.sin(a) * .95, Math.cos(a) * .95, (r() - .5) * .1, C.ink, .35); continue; }
        const h = Math.floor(a / TAU * 24) % 24;
        const n = hours[h] / max;
        const rad = 1.15 + Math.pow(r(), .7) * (.15 + 2.3 * n);
        const c = (h < 5 || h >= 21) ? C.violet : h < 11 ? C.amber : h < 17 ? C.lime : C.coral;
        put(i, Math.sin(a) * rad, Math.cos(a) * rad, (r() - .5) * .35, c, .3 + .7 * (rad - 1.15) / 2.45);
      }
      return { spin: 'z' };
    },
    galaxy(s) {
      const r = mulberry(5);
      const arm = (t, k) => { const a = k * TAU / 3 + t * 4.4, rad = .35 + t * 3.8; return [Math.cos(a) * rad, Math.sin(a) * rad]; };
      for (let i = 0; i < N; i++) {
        const k = i % 3, t = Math.pow(r(), .75);
        const [x, z] = arm(t, k);
        const spread = .55 * (1 - t * .5);
        const c = r() < .08 ? C.lime : ramp([C.ink, C.violet, C.cyan], t);
        put(i, x + (r() - .5) * spread, (r() - .5) * .3 * (1 - t * .6), z + (r() - .5) * spread, c, .35 + (1 - t) * .5);
        tilt(i, .5);
      }
      buildOrbs((s || []).slice(0, 8), arm);
      return { spin: 'y', orbs: true };
    },
    wave(s) {
      const r = mulberry(6), m = s?.months || Array(12).fill(1), max = Math.max(1, ...m);
      const at = x => { const f = Math.min(10.999, Math.max(0, x)), i = Math.floor(f), u = f - i, w = (1 - Math.cos(u * Math.PI)) / 2; return (m[i] * (1 - w) + m[i + 1] * w) / max; };
      for (let i = 0; i < N; i++) {
        const x = (r() - .5) * 8, z = (r() - .5) * 3.6;
        const v = at((x + 4) / 8 * 11);
        const h = v * 2 * Math.exp(-(z * z) / 1.8);
        const y = -1.1 + h + Math.sin(x * 3 + z * 2) * .04;
        put(i, x, y, z, ramp([C.violet, C.cyan, C.lime, C.coral], h / 2), .3 + h * .35);
        tilt(i, .35);
      }
      return { spin: 'none' };
    },
    helix() {
      const r = mulberry(7);
      for (let i = 0; i < N; i++) {
        const x = (r() - .5) * 9, a = x * 1.5;
        const kind = r();
        if (kind < .8) {
          const ph = kind < .4 ? 0 : Math.PI, rad = 1.15 + (r() - .5) * .15;
          put(i, x, Math.cos(a + ph) * rad, Math.sin(a + ph) * rad, kind < .4 ? C.lime : C.coral, .55 + r() * .4);
        } else {
          const xr = Math.round(x * 2.2) / 2.2, ar = xr * 1.5, u = (r() - .5) * 2;
          put(i, xr + (r() - .5) * .03, Math.cos(ar) * 1.15 * u, Math.sin(ar) * 1.15 * u, C.ink, .3);
        }
      }
      return { spin: 'x' };
    },
    rings(s) {
      const r = mulberry(8), n = s?.newArtists || Array(12).fill(1), max = Math.max(1, ...n);
      const cum = []; let tot = 0; for (const v of n) { tot += v + max * .15; cum.push(tot); }
      for (let i = 0; i < N; i++) {
        const x = r() * tot; let m = 0; while (cum[m] < x) m++;
        const a = r() * TAU, rad = .55 + m * .28 + (r() - .5) * .07;
        put(i, Math.cos(a) * rad, (r() - .5) * .08 + Math.sin(a * 3 + m) * .05, Math.sin(a) * rad, ramp(MONTH_RAMP, m / 12), .2 + .8 * n[m] / max);
        tilt(i, .95);
      }
      return { spin: 'y' };
    },
    crew(list) {
      const r = mulberry(9);
      list = list && list.length ? list : [{ color: PROFILE_COLORS[0], totalMin: 1, compat: null }];
      const maxMin = Math.max(1, ...list.map(p => p.totalMin || 1));
      const nodes = list.map((p, k) => {
        const radius = .45 + .75 * Math.sqrt((p.totalMin || maxMin * .5) / maxMin);
        if (k === 0) return { x: 0, y: 0, z: 0, radius, color: new THREE.Color(p.color) };
        const ang = (k - 1) / (list.length - 1) * TAU + .4;
        const dist = 1.6 + (1 - (p.compat ?? 50) / 100) * 2.8;
        return { x: Math.cos(ang) * dist, y: Math.sin(ang * 2) * .4, z: Math.sin(ang) * dist, radius, color: new THREE.Color(p.color) };
      });
      const weights = nodes.map(n => n.radius * n.radius); const wt = weights.reduce((a, b) => a + b, 0);
      const linkShare = nodes.length > 1 ? .12 : 0;
      for (let i = 0; i < N; i++) {
        if (r() < linkShare) {
          const k = 1 + Math.floor(r() * (nodes.length - 1)), u = r(), a = nodes[0], b = nodes[k];
          const c = tmp.copy(a.color).lerp(b.color, u);
          put(i, a.x + (b.x - a.x) * u + (r() - .5) * .05, a.y + (b.y - a.y) * u + (r() - .5) * .05, a.z + (b.z - a.z) * u + (r() - .5) * .05, c, .25);
          continue;
        }
        let x = r() * wt, k = 0; while (x > weights[k] && k < nodes.length - 1) { x -= weights[k]; k++; }
        const nd = nodes[k];
        const phi = Math.acos(2 * r() - 1), th = r() * TAU, rad = nd.radius * Math.cbrt(r());
        put(i, nd.x + Math.sin(phi) * Math.cos(th) * rad, nd.y + Math.cos(phi) * rad, nd.z + Math.sin(phi) * Math.sin(th) * rad, nd.color, .35 + .6 * (1 - rad / nd.radius));
      }
      return { spin: 'y' };
    },
    // Galaxy race: every player gets a spiral arm; their star travels along it toward the core.
    // list: [{ id, color, p }] with p from 0 (outer edge) to 1 (the core).
    race(list) {
      const r = mulberry(11);
      list = list && list.length ? list : [];
      const n = Math.max(1, list.length), R = innerWidth < 600 ? 2.15 : 3.6, TILT = .62;
      const track = (k, p) => { const a = k * TAU / n + p * 3.6 + .5, rad = .22 + (1 - p) * (R - .22); return [Math.cos(a) * rad, Math.sin(a) * rad]; };
      const per = Math.floor(Math.min(N * .045, N * .32 / n));
      let i = 0;
      const prev = new Map(markers.map(m => [m.id, m]));
      markers = list.map((pl, k) => {
        const [x, y] = track(k, Math.min(1, pl.p));
        const old = prev.get(pl.id);
        return { id: pl.id, tx: x, ty: y * Math.cos(TILT), tz: y * Math.sin(TILT), x: old ? old.x : x, y: old ? old.y : y * Math.cos(TILT), z: old ? old.z : y * Math.sin(TILT) };
      });
      // the stars, each with a short comet tail behind it (same particle slots every time, so they glide)
      list.forEach((pl, k) => {
        const c = new THREE.Color(pl.color), p = Math.min(1, pl.p);
        for (let j = 0; j < per; j++, i++) {
          if (j < per * .62) {
            const phi = Math.acos(2 * r() - 1), th = r() * TAU, rad = .2 * Math.pow(r(), 1.6);
            put(i, track(k, p)[0] + Math.sin(phi) * Math.cos(th) * rad, track(k, p)[1] + Math.cos(phi) * rad, Math.sin(phi) * Math.sin(th) * rad, c, 1.25 - rad * 2.5);
          } else {
            const back = Math.pow(r(), 1.5) * .16, [x, y] = track(k, Math.max(0, p - back));
            put(i, x + (r() - .5) * .06, y + (r() - .5) * .06, (r() - .5) * .05, c, .9 - back * 4);
          }
          tilt(i, TILT);
        }
      });
      const lanes = Math.floor(N * .55), core = Math.floor(N * .1);
      for (let j = 0; j < lanes; j++, i++) {
        const k = j % n, t = r(), [x, y] = track(k, t), sp = .1 + .3 * (1 - t);
        const c = list[k] ? tmp.copy(C.ink).lerp(new THREE.Color(list[k].color), .55) : C.ink;
        put(i, x + (r() - .5) * sp, y + (r() - .5) * sp, (r() - .5) * .12, c, .3 + .45 * t + (r() < .05 ? .6 : 0));
        tilt(i, TILT);
      }
      for (let j = 0; j < core && i < N; j++, i++) {
        const phi = Math.acos(2 * r() - 1), th = r() * TAU, rad = .42 * Math.pow(r(), 2);
        put(i, Math.sin(phi) * Math.cos(th) * rad, Math.cos(phi) * rad * .6, Math.sin(phi) * Math.sin(th) * rad, r() < .5 ? C.ink : C.lime, 1 - rad);
        tilt(i, TILT);
      }
      for (; i < N; i++) {
        const a = r() * TAU, rad = Math.sqrt(r()) * (R + 1.4);
        put(i, Math.cos(a) * rad, Math.sin(a) * rad, (r() - .5) * .5, r() < .5 ? C.violet : C.cyan, .06 + r() * .12);
        tilt(i, TILT);
      }
      return { spin: 'none', markers: true };
    },
    burst() {
      const r = mulberry(10);
      for (let i = 0; i < N; i++) {
        const phi = Math.acos(2 * r() - 1), th = r() * TAU;
        const rad = 1 + Math.pow(r(), 2.5) * 5.5;
        const c = ramp([C.lime, C.cyan, C.violet, C.coral], rad / 6.5);
        put(i, Math.sin(phi) * Math.cos(th) * rad, Math.cos(phi) * rad, Math.sin(phi) * Math.sin(th) * rad, c, 1.1 - rad / 7);
      }
      return { spin: 'y' };
    },
  };

  function buildOrbs(artists, arm) {
    for (const o of orbs) { orbGroup.remove(o.mesh, o.halo, o.photo); o.mesh.geometry.dispose(); o.mesh.material.dispose(); o.halo.material.dispose(); o.photo.material.map?.dispose(); o.photo.material.dispose(); }
    orbs = [];
    const max = Math.max(1, ...artists.map((a, i) => a.min ?? (50 - i)));
    artists.forEach((a, i) => {
      const t = .16 + i * .095, [x, z] = arm(t, i % 3);
      const size = .07 + .2 * Math.sqrt((a.min ?? (50 - i)) / max);
      const color = new THREE.Color(PROFILE_COLORS[i % PROFILE_COLORS.length]);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 32, 16), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0 }));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.setScalar(size * 5);
      const v = new THREE.Vector3(x, 0, z).applyAxisAngle(new THREE.Vector3(1, 0, 0), .5);
      mesh.position.copy(v); halo.position.copy(v);
      const photo = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      photo.scale.setScalar(size * 2.6); photo.position.copy(v); photo.visible = false;
      orbGroup.add(mesh, halo, photo);
      orbs.push({ mesh, halo, photo, color, name: a.name, rank: i + 1 });
    });
  }

  // Swap each artist orb for a round photo with a colored ring
  let pendingPictures = null;
  function setOrbPictures(urls) {
    pendingPictures = urls;
    urls.forEach((url, i) => {
      const o = orbs[i];
      if (!o || !url) return;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (orbs[i] !== o) return;
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d');
        g.save(); g.beginPath(); g.arc(128, 128, 116, 0, TAU); g.clip();
        g.drawImage(img, 0, 0, 256, 256); g.restore();
        g.lineWidth = 10; g.strokeStyle = '#' + o.color.getHexString();
        g.beginPath(); g.arc(128, 128, 120, 0, TAU); g.stroke();
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
        o.photo.material.map = tex; o.photo.material.needsUpdate = true;
        o.photo.visible = true; o.mesh.visible = false;
      };
      img.src = url;
    });
  }

  // ---------- picture mode: particles rebuild an image in its real colors ----------
  let picTarget = 0, picToken = 0;
  function loadImage(src) {
    if (src instanceof HTMLCanvasElement) return Promise.resolve(src);
    return new Promise((res, rej) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => res(img); img.onerror = () => rej(new Error('image'));
      img.src = src;
    });
  }
  /**
   * Morph the particles into a picture. src: image URL or canvas. round: crop to a circle (artists, people).
   * Resolves false if the image can't be read (then the current shape stays).
   */
  async function setPicture(src, { round = false, x = 0, y, size } = {}) {
    const token = ++picToken;
    let img;
    try { img = await loadImage(src); } catch { return false; }
    if (token !== picToken) return false;
    const fill = round ? Math.PI / 4 : 1;
    const G = Math.floor(Math.sqrt(N * .92 / fill));
    const c = document.createElement('canvas'); c.width = c.height = G;
    const g = c.getContext('2d', { willReadFrequently: true });
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, side = Math.min(w, h);
    g.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, G, G);
    let px;
    try { px = g.getImageData(0, 0, G, G).data; } catch { return false; } // image without CORS
    const mobile = innerWidth < 900;
    const W = size ?? (mobile ? 1.9 : 3.9), cell = W / G;
    const cells = [];
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      if (round) { const dx = gx + .5 - G / 2, dy = gy + .5 - G / 2; if (dx * dx + dy * dy > (G / 2) * (G / 2)) continue; }
      cells.push(gy * G + gx);
    }
    // shuffle which particle goes where, so the picture assembles from everywhere at once
    const r = mulberry(token * 97 + 13);
    for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
    let ar = 0, ag = 0, ab = 0;
    for (let i = 0; i < N; i++) {
      if (i < cells.length) {
        const k = cells[i], gx = k % G, gy = Math.floor(k / G);
        const R = px[k * 4] / 255, Gr = px[k * 4 + 1] / 255, B = px[k * 4 + 2] / 255;
        ar += R; ag += Gr; ab += B;
        tp[i * 3] = (gx + .5) * cell - W / 2; tp[i * 3 + 1] = W / 2 - (gy + .5) * cell; tp[i * 3 + 2] = (r() - .5) * .02;
        tc[i * 3] = R; tc[i * 3 + 1] = Gr; tc[i * 3 + 2] = B;
      } else {
        // spare particles drift in a faint halo in the picture's average color
        const n = Math.max(1, cells.length), a = r() * TAU, rad = W * (.62 + r() * .35);
        tp[i * 3] = Math.cos(a) * rad; tp[i * 3 + 1] = Math.sin(a) * rad; tp[i * 3 + 2] = (r() - .5) * .6;
        tc[i * 3] = ar / n * .25; tc[i * 3 + 1] = ag / n * .25; tc[i * 3 + 2] = ab / n * .25;
      }
    }
    mat.uniforms.uCell.value = cell;
    picTarget = 1;
    mat.blending = THREE.NormalBlending; mat.uniforms.uNormal.value = 1;
    state.spin = 'none';
    orbTarget = 0;
    state.baseX = x; state.picY = y;
    applyLayout();
    if (reduce) { pos.set(tp); col.set(tc); }
    return true;
  }

  function setShape(name, data, x = 0, y = 0) {
    picToken++; picTarget = 0; state.picY = null;
    const fn = shapes[name] || shapes.sphere;
    const res = fn(data) || {};
    if (!res.markers) markers = [];
    state.spin = res.spin || 'y';
    orbTarget = res.orbs ? 1 : 0;
    if (res.orbs && pendingPictures) setOrbPictures(pendingPictures);
    state.baseX = x; state.shapeY = y;
    applyLayout();
    if (reduce) { pos.set(tp); col.set(tc); }
  }
  function applyLayout() {
    const mobile = innerWidth < 900;
    state.targetX = mobile ? 0 : (state.baseX || 0);
    state.targetY = picTarget ? (mobile ? (state.picY ?? 3.6) : 0) : (mobile && state.baseX ? 1.3 : mobile ? (state.shapeY || 0) : 0);
    mat.uniforms.uFade.value = mobile && state.baseX && !picTarget ? .55 : 1;
  }

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    mat.uniforms.uViewH.value = h * renderer.getPixelRatio();
    camera.aspect = w / h;
    camera.position.z = w < 600 ? 12.5 : 9.5;
    camera.updateProjectionMatrix();
    applyLayout();
  }
  addEventListener('resize', resize); resize();
  const ndc = new THREE.Vector2(), ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hit = new THREE.Vector3(), prevHit = new THREE.Vector3(), vel = new THREE.Vector2();
  let lastMove = -1e9, hadHit = false;
  addEventListener('pointermove', e => {
    state.mouseX = e.clientX / innerWidth - .5; state.mouseY = e.clientY / innerHeight - .5;
    ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    lastMove = performance.now();
  });
  document.addEventListener('pointerleave', () => { lastMove = -1e9; });

  const clock = new THREE.Clock();
  const v3 = new THREE.Vector3();
  function frame() {
    const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;
    mat.uniforms.uTime.value = t;
    const k = reduce ? 1 : 1 - Math.exp(-dt * 2.6);
    const u = mat.uniforms.uPic;
    u.value += (picTarget - u.value) * (reduce ? 1 : 1 - Math.exp(-dt * 3));
    if (!picTarget && u.value < .02 && mat.blending !== THREE.AdditiveBlending) { u.value = 0; mat.blending = THREE.AdditiveBlending; mat.uniforms.uNormal.value = 0; }
    for (let i = 0; i < N * 3; i++) { pos[i] += (tp[i] - pos[i]) * k; col[i] += (tc[i] - col[i]) * k; }
    geo.attributes.position.needsUpdate = true; geo.attributes.aColor.needsUpdate = true;

    const sp = reduce ? 0 : dt * .07;
    const settle = (v) => v + ((Math.round(v / TAU) * TAU) - v) * k;
    spinner.rotation.y = state.spin === 'y' ? spinner.rotation.y + sp : settle(spinner.rotation.y);
    spinner.rotation.z = state.spin === 'z' ? spinner.rotation.z - sp * .6 : settle(spinner.rotation.z);
    spinner.rotation.x = state.spin === 'x' ? spinner.rotation.x + sp * 2 : settle(spinner.rotation.x);
    root.position.x += (state.targetX - root.position.x) * k;
    root.position.y += (state.targetY - root.position.y) * k;
    camera.position.x += (state.mouseX * .8 - camera.position.x) * .04;
    camera.position.y += (.4 - state.mouseY * .6 - camera.position.y) * .04;
    camera.lookAt(0, 0, 0);

    // where the cursor touches the picture plane, in the particles' own coordinates
    const uni = mat.uniforms;
    const active = performance.now() - lastMove < 1400 && uni.uPic.value > .3;
    if (active) {
      ray.setFromCamera(ndc, camera);
      spinner.updateMatrixWorld();
      if (ray.ray.intersectPlane(plane, hit)) {
        spinner.worldToLocal(hit);
        if (hadHit) vel.set((hit.x - prevHit.x) / Math.max(dt, .008), (hit.y - prevHit.y) / Math.max(dt, .008)).clampLength(0, 3);
        prevHit.copy(hit); hadHit = true;
        uni.uMouse.value.lerp(hit, .35);
      }
    } else hadHit = false;
    uni.uMouseVel.value.lerp(active ? vel : vel.set(0, 0), .12);
    uni.uHover.value += ((active ? 1 : 0) - uni.uHover.value) * (1 - Math.exp(-dt * 5));

    orbOpacity += (orbTarget - orbOpacity) * k;
    const labels = [];
    for (const o of orbs) {
      o.mesh.material.opacity = orbOpacity * .9; o.halo.material.opacity = orbOpacity * .55; o.photo.material.opacity = orbOpacity;
      o.mesh.getWorldPosition(v3); v3.project(camera);
      labels.push({ name: o.name, rank: o.rank, x: (v3.x + 1) / 2 * innerWidth, y: (1 - v3.y) / 2 * innerHeight - 18, visible: orbOpacity > .5 && v3.z < 1 });
    }
    onLabels?.(labels);
    if (onMarkers) {
      spinner.updateMatrixWorld();
      onMarkers(markers.map(m => {
        m.x += (m.tx - m.x) * k; m.y += (m.ty - m.y) * k; m.z += (m.tz - m.z) * k;
        v3.set(m.x, m.y, m.z); spinner.localToWorld(v3); v3.project(camera);
        return { id: m.id, x: (v3.x + 1) / 2 * innerWidth, y: (1 - v3.y) / 2 * innerHeight };
      }));
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return { setShape, setOrbPictures, setPicture };
}
