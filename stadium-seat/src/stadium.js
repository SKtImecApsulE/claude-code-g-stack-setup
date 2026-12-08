import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  pitchTexture, concreteTexture, facadeTexture, ledTexture, screenTexture, groundTexture,
} from './textures.js';

// The bowl follows a superellipse around the pitch. ring(d, t) is that outline
// pushed out by d metres; every tier, seat row, box and the roof sit on one.
export const A0 = 60, B0 = 41, N = 2.4;
const E = 2 / N, TAU = Math.PI * 2;
export const T0 = -0.75 * Math.PI; // block 1 of every tier starts at the north-west corner

export function ring(d, t) {
  const c = Math.cos(t), s = Math.sin(t);
  return [(A0 + d) * Math.sign(c) * Math.abs(c) ** E, (B0 + d) * Math.sign(s) * Math.abs(s) ** E];
}

export function ringNormal(d, t) {
  const [x, z] = ring(d, t);
  const a = A0 + d, b = B0 + d;
  const gx = (Math.sign(x) * Math.abs(x / a) ** (N - 1)) / a;
  const gz = (Math.sign(z) * Math.abs(z / b) ** (N - 1)) / b;
  const l = Math.hypot(gx, gz) || 1;
  return [gx / l, gz / l];
}

// Inverse of ring(): the offset d and parameter t of the outline through (x, z).
export function ringCoords(x, z) {
  let lo = -40, hi = 2000;
  for (let i = 0; i < 48; i++) {
    const m = (lo + hi) / 2;
    const f = Math.abs(x / (A0 + m)) ** N + Math.abs(z / (B0 + m)) ** N;
    if (f > 1) lo = m; else hi = m;
  }
  const d = (lo + hi) / 2;
  const c = Math.sign(x) * Math.abs(x / (A0 + d)) ** (N / 2);
  const s = Math.sign(z) * Math.abs(z / (B0 + d)) ** (N / 2);
  return [d, Math.atan2(s, c)];
}

// Arc-length table for one outline, so seats and blocks are spaced in metres.
class Arc {
  constructor(d, t0 = T0, M = 2048) {
    this.t0 = t0;
    this.M = M;
    this.L = new Float64Array(M + 1);
    let [px, pz] = ring(d, t0);
    for (let i = 1; i <= M; i++) {
      const [x, z] = ring(d, t0 + (TAU * i) / M);
      this.L[i] = this.L[i - 1] + Math.hypot(x - px, z - pz);
      px = x; pz = z;
    }
    this.len = this.L[M];
  }
  sAt(t) {
    let u = ((t - this.t0) / TAU) % 1;
    if (u < 0) u += 1;
    u *= this.M;
    const i = Math.min(this.M - 1, Math.floor(u));
    return this.L[i] + (this.L[i + 1] - this.L[i]) * (u - i);
  }
  tAt(s) {
    s = ((s % this.len) + this.len) % this.len;
    let lo = 0, hi = this.M;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.L[m] <= s) lo = m; else hi = m;
    }
    const f = (s - this.L[lo]) / (this.L[lo + 1] - this.L[lo] || 1);
    return this.t0 + (TAU * (lo + f)) / this.M;
  }
}

export const TIERS = [
  { key: 'lower', name: 'Lower Tier', rows: 30, depth: 0.8, rise: 0.38, d0: 2, h0: 1.2, blocks: 28, base: 950 },
  { key: 'middle', name: 'Middle Tier', rows: 24, depth: 0.8, rise: 0.5, d0: 29, h0: 17, blocks: 32, base: 1250 },
  { key: 'upper', name: 'Upper Tier', rows: 38, depth: 0.85, rise: 0.62, d0: 53, h0: 34.5, blocks: 40, base: 650 },
];
for (const t of TIERS) {
  t.dEnd = t.d0 + t.rows * t.depth;
  t.hTop = t.h0 + (t.rows - 1) * t.rise;
}
export const BOX_FLOOR = TIERS[1].hTop + 0.9;
export const FACADE_D = TIERS[2].dEnd + 1.2;
const ROOF = { dIn: 64, dOut: 89, hIn: 63.5, hOut: 67, trusses: 48 };

export const STANDS = {
  north: { name: 'North Stand', gate: 'N' },
  east: { name: 'East Stand', gate: 'E' },
  south: { name: 'South Stand', gate: 'S' },
  west: { name: 'West Stand', gate: 'W' },
};

function hash(a, b, c) {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Sweep a radial profile [[d, h], ...] all the way round. Each profile segment
// gets its own vertices so step edges stay sharp.
function sweep(profile, { segs = 360, uRepeat = 1, vScale = 1 } = {}) {
  const pos = [], uv = [], idx = [];
  const ring0 = [];
  for (let j = 0; j <= segs; j++) ring0.push((j / segs) * TAU);
  let v = 0;
  for (let p = 0; p < profile.length - 1; p++) {
    const [d1, h1] = profile[p], [d2, h2] = profile[p + 1];
    const len = Math.hypot(d2 - d1, h2 - h1);
    if (len < 1e-6) continue;
    const base = pos.length / 3;
    for (let j = 0; j <= segs; j++) {
      const t = ring0[j];
      const [x1, z1] = ring(d1, t), [x2, z2] = ring(d2, t);
      pos.push(x1, h1, z1, x2, h2, z2);
      const u = (j / segs) * uRepeat;
      uv.push(u, v * vScale, u, (v + len) * vScale);
    }
    for (let j = 0; j < segs; j++) {
      const a = base + j * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    v += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bowlProfile() {
  const P = [[-0.5, 0.06], [TIERS[0].d0, 0.06]];
  TIERS.forEach((tier, i) => {
    for (let r = 0; r < tier.rows; r++) {
      const d = tier.d0 + r * tier.depth, h = tier.h0 + r * tier.rise;
      P.push([d, h], [d + tier.depth, h]);
    }
    const next = TIERS[i + 1];
    if (next) {
      P.push([tier.dEnd, tier.hTop + 0.9], [next.d0, tier.hTop + 0.9]);
    } else {
      P.push([tier.dEnd, tier.hTop + 1.1], [FACADE_D, tier.hTop + 1.1]);
    }
  });
  return P;
}

// Phones get a lighter seat: the back as a box, the cushion as one top face
// (28 vertices instead of 48), which still reads as a seat up close.
function liteSeatGeometry() {
  const cushion = new THREE.PlaneGeometry(0.44, 0.4);
  cushion.rotateX(-Math.PI / 2);
  cushion.translate(0, 0.46, 0.04);
  const back = new THREE.BoxGeometry(0.44, 0.48, 0.06);
  back.rotateX(-0.12);
  back.translate(0, 0.7, -0.17);
  return mergeGeometries([cushion, back]);
}

function seatGeometry(scale = 1) {
  const cushion = new THREE.BoxGeometry(0.44, 0.08, 0.4);
  cushion.translate(0, 0.42, 0.04);
  const back = new THREE.BoxGeometry(0.44, 0.48, 0.06);
  back.rotateX(-0.12);
  back.translate(0, 0.7, -0.17);
  const g = mergeGeometries([cushion, back]);
  if (scale !== 1) g.scale(scale, scale, scale);
  return g;
}

function buildSeats(scene, lite) {
  const SEAT = 0.5, AISLE = 1.1;
  const pos = [], nrm = [], tierA = [], blockA = [], rowA = [], numA = [], priceA = [], soldA = [];
  const blocks = [];
  const tierBounds = [];
  TIERS.forEach((tier, ti) => {
    const dMid = tier.d0 + (tier.rows * tier.depth) / 2;
    const mid = new Arc(dMid);
    const K = tier.blocks;
    const tb = [];
    for (let k = 0; k <= K; k++) tb.push(k === K ? T0 + TAU : mid.tAt((mid.len * k) / K));
    tierBounds.push(tb);
    const rowArcs = [];
    for (let r = 0; r < tier.rows; r++) rowArcs.push(new Arc(tier.d0 + r * tier.depth + tier.depth * 0.55));
    for (let k = 0; k < K; k++) {
      const tMid = (tb[k] + tb[k + 1]) / 2;
      const [cx, cz] = ring(dMid, tMid);
      const long = Math.abs(cz) / (B0 + dMid) > Math.abs(cx) / (A0 + dMid);
      const stand = long ? (cz < 0 ? 'north' : 'south') : (cx < 0 ? 'west' : 'east');
      const central = long ? Math.max(0, 1 - Math.abs(cx) / (A0 + dMid)) : 0;
      const demand = 0.18 + 0.5 * central + (ti === 1 ? 0.1 : ti === 2 ? -0.05 : 0);
      const block = {
        id: blocks.length, tier: ti, k, number: (ti + 1) * 100 + k + 1, stand,
        start: pos.length / 3, rowStart: [], tMid, dMid, minPrice: Infinity, maxPrice: 0, free: 0,
      };
      for (let r = 0; r < tier.rows; r++) {
        block.rowStart.push(pos.length / 3);
        const arc = rowArcs[r];
        const sA = arc.sAt(tb[k]) + AISLE / 2;
        const sB = (k + 1 === K ? arc.len : arc.sAt(tb[k + 1])) - AISLE / 2;
        const n = Math.max(0, Math.floor((sB - sA) / SEAT));
        const off = (sB - sA - n * SEAT) / 2;
        const d = tier.d0 + r * tier.depth + tier.depth * 0.55;
        const h = tier.h0 + r * tier.rise;
        const rowBoost = Math.abs(r - tier.rows * 0.45) < tier.rows * 0.2 ? 1.06 : 1;
        const price = Math.round((tier.base * (long ? 1 : 0.8) * (1 + 0.3 * central) * rowBoost) / 50) * 50;
        for (let i = 0; i < n; i++) {
          const t = arc.tAt(sA + off + (i + 0.5) * SEAT);
          const [x, z] = ring(d, t);
          const [nx, nz] = ringNormal(d, t);
          pos.push(x, h, z);
          nrm.push(nx, nz);
          tierA.push(ti);
          blockA.push(block.id);
          rowA.push(r + 1);
          numA.push(i + 1);
          priceA.push(price);
          const cluster = hash(block.id, r >> 1, Math.floor(i / 5)) * 0.75 + hash(block.id + 7, r, i) * 0.25;
          const sold = cluster < demand ? 1 : 0;
          soldA.push(sold);
          if (!sold) {
            block.free++;
            block.minPrice = Math.min(block.minPrice, price);
            block.maxPrice = Math.max(block.maxPrice, price);
          }
        }
      }
      block.rowStart.push(pos.length / 3);
      block.end = pos.length / 3;
      const mr = Math.floor(tier.rows / 2);
      const ci = Math.floor((block.rowStart[mr] + block.rowStart[mr + 1]) / 2);
      block.center = new THREE.Vector3(pos[ci * 3], pos[ci * 3 + 1], pos[ci * 3 + 2]);
      block.normal = new THREE.Vector3(nrm[ci * 2], 0, nrm[ci * 2 + 1]);
      blocks.push(block);
    }
  });

  const count = pos.length / 3;
  const geo = lite ? liteSeatGeometry() : seatGeometry();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.08 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const red = new THREE.Color('#b8142a'), blue = new THREE.Color('#2149b0'), c = new THREE.Color();
  const baseColors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    q.setFromAxisAngle(up, Math.atan2(-nrm[i * 2], -nrm[i * 2 + 1]));
    p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    m.compose(p, q, one);
    mesh.setMatrixAt(i, m);
    c.copy(hash(i, 3, 11) < 0.085 ? blue : red).multiplyScalar(0.9 + hash(i, 5, 2) * 0.18);
    mesh.setColorAt(i, c);
    baseColors[i * 3] = c.r; baseColors[i * 3 + 1] = c.g; baseColors[i * 3 + 2] = c.b;
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);

  const carpet = lite ? buildCarpet(scene, blocks, pos, nrm) : null;

  // Stands: centre and outward normal from their middle-tier blocks; gates 1-4 along the stand.
  const stands = {};
  for (const key of Object.keys(STANDS)) {
    const own = blocks.filter((b) => b.stand === key);
    const midTier = own.filter((b) => b.tier === 1);
    const center = new THREE.Vector3(), normal = new THREE.Vector3();
    midTier.forEach((b) => { center.add(b.center); normal.add(b.normal); });
    center.divideScalar(midTier.length);
    normal.setY(0).normalize();
    const along = (b) => (key === 'north' || key === 'south' ? b.center.x : b.center.z);
    const vals = own.map(along);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    own.forEach((b) => {
      b.gate = STANDS[key].gate + (1 + Math.min(3, Math.floor(((along(b) - lo) / (hi - lo + 1e-6)) * 4)));
    });
    stands[key] = {
      key, ...STANDS[key], blocks: own.map((b) => b.id), center, normal,
      minPrice: Math.min(...own.map((b) => b.minPrice)),
      free: own.reduce((s, b) => s + b.free, 0),
    };
  }

  // Invisible sloped shells, one per tier, for picking: a hit point maps back
  // to tier, row and block through ringCoords(), then to the nearest seat.
  const shells = TIERS.map((tier, ti) => {
    const g = sweep([[tier.d0, tier.h0 + 0.5], [tier.dEnd, tier.hTop + 0.5]], { segs: 256 });
    const s = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    s.userData.tier = ti;
    s.updateMatrixWorld();
    return s;
  });

  return {
    mesh, carpet, baseColors, count, blocks, stands, shells, tierBounds,
    pos: new Float32Array(pos), nrm: new Float32Array(nrm),
    tier: Uint8Array.from(tierA), block: Uint16Array.from(blockA), row: Uint8Array.from(rowA),
    num: Uint16Array.from(numA), price: Uint16Array.from(priceA), sold: Uint8Array.from(soldA),
  };
}

// Phones swap the seats for this when the camera is far away: one slanted strip
// per row of each block, running from the front of the cushions up to the top
// of the backs, in the average colour of that row's seats. About 45k vertices
// instead of 2.9 million; from a distance the two look alike.
function buildCarpet(scene, blocks, pos, nrm) {
  const STEP = 6, HALF = 0.25;
  const P = [], idx = [];
  const add = (x, y, z) => P.push(x, y, z);
  for (const B of blocks) {
    B.carpet = [];
    for (let r = 0; r + 1 < B.rowStart.length; r++) {
      const a = B.rowStart[r], b = B.rowStart[r + 1];
      const v0 = P.length / 3;
      if (b > a) {
        const samples = [];
        for (let i = a; i < b - 1; i += STEP) samples.push(i);
        samples.push(b - 1);
        samples.forEach((i, j) => {
          let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
          const nx = nrm[i * 2], nz = nrm[i * 2 + 1];
          // Run the strip half a seat past the first and last seat.
          if (samples.length > 1 && (j === 0 || j === samples.length - 1)) {
            const o = j === 0 ? samples[1] : samples[j - 1];
            const dx = x - pos[o * 3], dz = z - pos[o * 3 + 2], l = Math.hypot(dx, dz) || 1;
            x += (dx / l) * HALF; z += (dz / l) * HALF;
          }
          add(x - nx * 0.2, y + 0.44, z - nz * 0.2);
          add(x + nx * 0.2, y + 0.95, z + nz * 0.2);
          if (j > 0) {
            const q = v0 + (j - 1) * 2;
            idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
          }
        });
      }
      B.carpet.push([v0, P.length / 3]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(P.length), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    // Darker than white: real seats show shadowed gaps between them.
    color: 0xc4c4c4, vertexColors: true, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide,
  }));
  m.visible = false;
  scene.add(m);
  return m;
}

function buildBoxes(scene) {
  const D = (TIERS[1].dEnd + TIERS[2].d0) / 2, W = 5.2, GAP = 0.4, DEPTH = TIERS[2].d0 - TIERS[1].dEnd - 0.2, H = 4.1;
  const arc = new Arc(D);
  const wood = new THREE.MeshStandardMaterial({ color: '#3b2a22', roughness: 0.7 });
  const white = new THREE.MeshStandardMaterial({ color: '#f1efe9', roughness: 0.5 });
  const leather = new THREE.MeshStandardMaterial({ color: '#b98a5e', roughness: 0.4 });
  const frame = new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.4, metalness: 0.6 });
  const light = new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffe2a8', emissiveIntensity: 1.4 });
  const seatG = seatGeometry(1.05);
  const boxes = [];
  [['north', -Math.PI / 2], ['south', Math.PI / 2]].forEach(([side, tc], si) => {
    const sc = arc.sAt(tc);
    for (let j = 0; j < 12; j++) {
      const t = arc.tAt(sc + (j - 5.5) * (W + GAP) * (side === 'north' ? 1 : -1));
      const [x, z] = ring(D, t);
      const [nx, nz] = ringNormal(D, t);
      const g = new THREE.Group();
      g.position.set(x, BOX_FLOOR, z);
      g.rotation.y = Math.atan2(-nx, -nz);
      const part = (geo, mat, px, py, pz) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(px, py, pz);
        m.castShadow = m.receiveShadow = true;
        g.add(m);
        return m;
      };
      part(new THREE.BoxGeometry(W, 0.2, DEPTH), white, 0, -0.1, 0);
      part(new THREE.BoxGeometry(W, 0.25, DEPTH), white, 0, H, 0);
      part(new THREE.BoxGeometry(W, H, 0.15), wood, 0, H / 2, -DEPTH / 2);
      part(new THREE.BoxGeometry(0.15, H, DEPTH), wood, -W / 2, H / 2, 0);
      part(new THREE.BoxGeometry(0.15, H, DEPTH), wood, W / 2, H / 2, 0);
      part(new THREE.BoxGeometry(W * 0.8, 0.04, 1.2), light, 0, H - 0.14, 0);
      part(new THREE.BoxGeometry(W - 0.3, 0.35, DEPTH / 2), white, 0, 0.17, -DEPTH / 4);
      part(new THREE.BoxGeometry(W * 0.7, 1.0, 0.5), wood, 0, 0.85, -DEPTH / 2 + 0.4);
      for (let s = 0; s < 4; s++) {
        const sx = -1.5 + s;
        const front = new THREE.Mesh(seatG, leather);
        front.position.set(sx, 0, DEPTH / 2 - 0.85);
        g.add(front);
        const rear = new THREE.Mesh(seatG, leather);
        rear.position.set(sx, 0.35, -0.2);
        g.add(rear);
      }
      const glassMat = new THREE.MeshStandardMaterial({
        color: '#a9cbe6', roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.22,
        emissive: '#ff7a1a', emissiveIntensity: 0, depthWrite: false,
      });
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, H - 0.2), glassMat);
      glass.position.set(0, H / 2, DEPTH / 2);
      g.add(glass);
      part(new THREE.BoxGeometry(W, 0.05, 0.05), frame, 0, 1.0, DEPTH / 2);
      const hit = new THREE.Mesh(new THREE.BoxGeometry(W, H, DEPTH), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(0, H / 2, 0);
      g.add(hit);
      scene.add(g);
      g.updateMatrixWorld(true);
      const num = si * 12 + j + 1;
      hit.userData.box = boxes.length;
      boxes.push({
        id: boxes.length, num, side, group: g, glassMat, hit,
        sold: [3, 7, 9, 14, 18, 22].includes(num),
        price: j >= 4 && j <= 7 ? 4250 : 3750,
        eye: new THREE.Vector3(0, 0.35 + 1.3, -0.35).applyMatrix4(g.matrixWorld),
        center: new THREE.Vector3(0, H / 2, 0).applyMatrix4(g.matrixWorld),
        normal: new THREE.Vector3(nx, 0, nz),
      });
    }
  });
  return boxes;
}

function buildRoof(scene, lite) {
  const { dIn, dOut, hIn, hOut, trusses } = ROOF;
  // segs stays a multiple of the truss count so a vertex sits under every truss.
  const segs = lite ? 336 : 720, rad = 10;
  const pos = [], idx = [];
  for (let j = 0; j <= segs; j++) {
    const t = (j / segs) * TAU;
    const sag = Math.abs(Math.sin((trusses * t) / 2));
    for (let i = 0; i <= rad; i++) {
      const u = i / rad;
      const [x, z] = ring(dIn + (dOut - dIn) * u, t);
      pos.push(x, hIn + (hOut - hIn) * u - 1.5 * Math.sin(Math.PI * u) * sag, z);
    }
  }
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < rad; i++) {
      const a = j * (rad + 1) + i, b = a + 1, c = a + rad + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: '#f7f5f0', roughness: 0.55, side: THREE.DoubleSide, transparent: true, opacity: 0.9,
  });
  const membrane = new THREE.Mesh(g, mat);
  membrane.castShadow = true;
  membrane.receiveShadow = true;
  scene.add(membrane);

  const steel = new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 0.35, metalness: 0.6 });
  const beams = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, trusses);
  const cols = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 0.85, hOut, 10), steel, trusses);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), o = new THREE.Object3D();
  for (let j = 0; j < trusses; j++) {
    const t = (j / trusses) * TAU;
    const [x1, z1] = ring(dIn, t), [x2, z2] = ring(dOut, t);
    const a = new THREE.Vector3(x1, hIn + 0.4, z1), b = new THREE.Vector3(x2, hOut + 0.4, z2);
    o.position.copy(a).add(b).multiplyScalar(0.5);
    o.lookAt(b);
    o.scale.set(0.5, 1.1, a.distanceTo(b));
    o.updateMatrix();
    beams.setMatrixAt(j, o.matrix);
    m.compose(new THREE.Vector3(x2, hOut / 2, z2), q, new THREE.Vector3(1, 1, 1));
    cols.setMatrixAt(j, m);
  }
  beams.castShadow = cols.castShadow = true;
  scene.add(beams, cols);
  for (const [d, h, r] of [[dIn, hIn, 0.75], [dOut, hOut, 0.6]]) {
    const pts = [];
    for (let i = 0; i < 400; i++) {
      const [x, z] = ring(d, (i / 400) * TAU);
      pts.push(new THREE.Vector3(x, h, z));
    }
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), lite ? 240 : 600, r, 8, true), steel);
    tube.castShadow = true;
    scene.add(tube);
  }
  return mat;
}

function buildPitch(scene) {
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(124, 86),
    new THREE.MeshStandardMaterial({ map: pitchTexture(), roughness: 0.92 }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.03;
  plane.receiveShadow = true;
  scene.add(plane);
  const post = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
  for (const s of [-1, 1]) {
    const x = s * 52.5;
    for (const z of [-3.66, 3.66]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.44, 8), post);
      p.position.set(x, 1.22, z);
      p.castShadow = true;
      scene.add(p);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 7.44, 8), post);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(x, 2.44, 0);
    bar.castShadow = true;
    const net = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2.44, 7.32),
      new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.18, depthWrite: false }),
    );
    net.position.set(x + s * 1, 1.22, 0);
    scene.add(bar, net);
  }
}

function buildPark(scene, lite) {
  const SIZE = 900, PLAZA = FACADE_D + 18, RINGPATH = 150;
  const paths = [0.35, 1.95, 3.5, 5.1].map((a) => {
    const [x1, z1] = ring(PLAZA - 4, a);
    return [x1, z1, Math.cos(a) * 440, Math.sin(a) * 440];
  });
  const pond = { x: 255, z: -210, rx: 62, rz: 36 };
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE, SIZE),
    new THREE.MeshStandardMaterial({
      map: groundTexture(SIZE, ring, PLAZA, RINGPATH, paths, pond), roughness: 1,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const nearPath = (x, z) => paths.some(([x1, z1, x2, z2]) => {
    const dx = x2 - x1, dz = z2 - z1;
    const u = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - x1 - u * dx, z - z1 - u * dz) < 7;
  });
  const trees = [];
  let guard = 0;
  while (trees.length < (lite ? 500 : 1300) && guard++ < 40000) {
    // Phones keep the trees near the stadium, where the camera looks, and drop the far ones.
    const spread = lite ? 560 : SIZE - 30;
    const cx = (Math.random() - 0.5) * spread, cz = (Math.random() - 0.5) * spread;
    const [d] = ringCoords(cx, cz);
    if (d < PLAZA + 5 || Math.abs(d - RINGPATH) < 7) continue;
    if (((cx - pond.x) / (pond.rx + 8)) ** 2 + ((cz - pond.z) / (pond.rz + 8)) ** 2 < 1) continue;
    if (nearPath(cx, cz)) continue;
    trees.push([cx, cz, 2.6 + Math.random() * 2.8]);
  }
  const canopy = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }),
    trees.length,
  );
  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.32, 1, 6),
    new THREE.MeshStandardMaterial({ color: '#5a4330', roughness: 1 }),
    trees.length,
  );
  const o = new THREE.Object3D(), c = new THREE.Color();
  const greens = ['#2f5a26', '#3c6b2c', '#466f2a', '#2a4f2a', '#557a2f'];
  trees.forEach(([x, z, r], i) => {
    o.position.set(x, r * 0.9 + 2.4, z);
    o.scale.set(r, r * 1.15, r);
    o.rotation.set(0, Math.random() * TAU, 0);
    o.updateMatrix();
    canopy.setMatrixAt(i, o.matrix);
    c.set(greens[i % greens.length]);
    canopy.setColorAt(i, c);
    o.position.set(x, 1.5, z);
    o.scale.set(1, 3, 1);
    o.updateMatrix();
    trunk.setMatrixAt(i, o.matrix);
  });
  canopy.castShadow = true;
  scene.add(canopy, trunk);
}

// lite: phones and other small screens get fewer trees and simpler seats.
export function buildStadium(scene, { lite = false } = {}) {
  // Around the ring: 240 segments stay within 1.3 cm of the true curve (480: 0.3 cm).
  const segs = lite ? 240 : 480;
  const concrete = concreteTexture();
  concrete.repeat.set(1, 1);
  const bowl = new THREE.Mesh(
    sweep(bowlProfile(), { segs, uRepeat: 240, vScale: 0.25 }),
    new THREE.MeshStandardMaterial({ map: concrete, color: '#d8d3ca', roughness: 0.95, side: THREE.DoubleSide }),
  );
  bowl.castShadow = bowl.receiveShadow = true;
  scene.add(bowl);

  const facadeTex = facadeTexture();
  const facade = new THREE.Mesh(
    sweep([[FACADE_D, 0], [FACADE_D, TIERS[2].hTop + 2.6]], { segs, uRepeat: 150, vScale: 1 / (TIERS[2].hTop + 2.6) }),
    new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.4, metalness: 0.2, side: THREE.DoubleSide }),
  );
  facade.castShadow = facade.receiveShadow = true;
  scene.add(facade);

  const led = ledTexture();
  const ledMat = new THREE.MeshBasicMaterial({ map: led, side: THREE.DoubleSide });
  for (const [d, h1, h2, rep] of [
    [-3.5, 0.03, 0.95, 10],
    [TIERS[1].d0 - 0.08, TIERS[0].hTop + 1.2, TIERS[1].h0 - 0.3, 14],
    [TIERS[2].d0 - 0.08, BOX_FLOOR + 0.5, TIERS[2].h0 - 0.4, 18],
  ]) {
    scene.add(new THREE.Mesh(sweep([[d, h1], [d, h2]], { segs, uRepeat: rep }), ledMat));
  }

  const screenMat = new THREE.MeshBasicMaterial({ map: screenTexture() });
  for (const t of [0, Math.PI]) {
    const [x, z] = ring(70, t);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(26, 9), screenMat);
    s.position.set(x, 56.5, z);
    s.lookAt(0, 52, 0);
    const back = new THREE.Mesh(new THREE.BoxGeometry(27, 10, 0.8), new THREE.MeshStandardMaterial({ color: '#1b1f26' }));
    back.position.copy(s.position);
    back.quaternion.copy(s.quaternion);
    back.translateZ(-0.45);
    scene.add(s, back);
  }

  buildPitch(scene);
  const seats = buildSeats(scene, lite);
  const boxes = buildBoxes(scene);
  const roofMat = buildRoof(scene, lite);
  buildPark(scene, lite);
  return { seats, boxes, roofMat, bowl };
}
