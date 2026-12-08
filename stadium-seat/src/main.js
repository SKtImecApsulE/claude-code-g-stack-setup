import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildStadium, ringCoords, TIERS, T0, BOX_FLOOR } from './stadium.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('en-US');
const TAU = Math.PI * 2;
const touch = matchMedia('(pointer: coarse)').matches;
const small = Math.min(innerWidth, innerHeight) < 600;
document.body.classList.toggle('touch', touch);

// ---------- renderer, scene, light ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
// Phones skip shadows: the shadow pass draws the whole scene a second time each frame.
renderer.shadowMap.enabled = !small;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#d8d2c4', 520, 1500);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 4000);

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(1800, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 vP;
      void main(){ float h = normalize(vP).y;
        vec3 hor = vec3(.93,.86,.74), zen = vec3(.42,.62,.88);
        gl_FragColor = vec4(mix(hor, zen, pow(clamp(h,0.,1.), .55)), 1.); }`,
  }),
);
scene.add(sky);
scene.add(new THREE.HemisphereLight('#dbe8ff', '#4d5a3a', 0.75));
const sun = new THREE.DirectionalLight('#ffd9a8', 2.7);
sun.position.set(-230, 150, 130);
sun.castShadow = !small;
sun.shadow.mapSize.setScalar(4096);
Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 20, far: 800 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
scene.add(sun);

const S = buildStadium(scene, { lite: small });
const seats = S.seats;
const blocks = seats.blocks;
const stands = seats.stands;
const boxes = S.boxes;

// ---------- seat colours ----------
const colors = seats.mesh.instanceColor.array;
const base = seats.baseColors;
const lin = (hex) => new THREE.Color(hex);
const C = {
  hl: lin('#ff7a1a'), hlDim: lin('#c4561a'), seat: lin('#ffb020'), sel: lin('#ffd23a'), sold: lin('#8e9196'),
};

const st = {
  mode: 'intro', stand: null, block: null, seat: -1, box: -1, hover: null, token: 0,
  kept: false, look: { yaw: 0, pitch: 0 }, eye: null, lookTarget: null,
};

function colorFor(i, b) {
  if (i === st.seat && st.mode !== 'block') return C.sel;
  const sold = seats.sold[i];
  const h = st.hover;
  if (h) {
    if (h.kind === 'seat' && h.id === i) return C.seat;
    if (h.kind === 'block' && h.id === b) return sold ? C.sold : C.hl;
    if (h.kind === 'stand' && blocks[b].stand === h.id) return sold ? C.hlDim : C.hl;
  }
  if (st.block === b && st.mode === 'block' && sold) return C.sold;
  return null;
}

let painted = new Set();
function repaint() {
  const need = new Set();
  const h = st.hover;
  if (h?.kind === 'stand') stands[h.id].blocks.forEach((b) => need.add(b));
  if (h?.kind === 'block') need.add(h.id);
  if (h?.kind === 'seat') need.add(seats.block[h.id]);
  if (st.block !== null) need.add(st.block);
  if (st.seat >= 0) need.add(seats.block[st.seat]);
  for (const b of new Set([...painted, ...need])) {
    const { start, end } = blocks[b];
    for (let i = start; i < end; i++) {
      const c = colorFor(i, b);
      const o = i * 3;
      if (c) { colors[o] = c.r; colors[o + 1] = c.g; colors[o + 2] = c.b; }
      else { colors[o] = base[o]; colors[o + 1] = base[o + 1]; colors[o + 2] = base[o + 2]; }
    }
  }
  for (const b of new Set([...painted, ...need])) paintCarpet(b);
  painted = need;
  seats.mesh.instanceColor.needsUpdate = true;
}

// The far-away stand-in for the seats (phones only): each row strip takes the
// average colour of its seats, so highlights still show from a distance.
const carpet = seats.carpet;
function paintCarpet(b) {
  if (!carpet) return;
  const B = blocks[b], out = carpet.geometry.attributes.color;
  B.carpet.forEach(([v0, v1], r) => {
    const a = B.rowStart[r], e = B.rowStart[r + 1];
    let cr = 0, cg = 0, cb = 0;
    for (let i = a; i < e; i++) { cr += colors[i * 3]; cg += colors[i * 3 + 1]; cb += colors[i * 3 + 2]; }
    const n = Math.max(1, e - a);
    for (let v = v0; v < v1; v++) out.setXYZ(v, cr / n, cg / n, cb / n);
  });
  out.needsUpdate = true;
}
blocks.forEach((B) => paintCarpet(B.id));

// Seats are swapped for the carpet once a seat would be under about 3 pixels
// tall on screen, judged at the nearest seat. The gap between the two limits
// stops it flickering at the boundary.
const tierLast = TIERS[TIERS.length - 1];
function nearestSeatDistance(p) {
  const [d] = ringCoords(p.x, p.z);
  const dc = Math.min(Math.max(d, TIERS[0].d0), tierLast.dEnd);
  let h = tierLast.hTop;
  for (const t of TIERS) {
    if (dc <= t.dEnd) { h = t.h0 + (Math.max(0, dc - t.d0) / t.depth) * t.rise; break; }
  }
  return Math.hypot(d - dc, p.y - h);
}
const vpSize = new THREE.Vector2();
function seatPixels() {
  renderer.getDrawingBufferSize(vpSize);
  const dist = Math.max(0.1, nearestSeatDistance(camera.position));
  return (0.5 * vpSize.y) / (2 * dist * Math.tan((camera.fov * Math.PI) / 360));
}
function updateSeatDetail() {
  if (!carpet) return;
  const px = seatPixels();
  const far = carpet.visible ? px < 3.6 : px < 3;
  carpet.visible = far;
  seats.mesh.visible = !far;
}

function paintBoxes() {
  const vip = st.mode === 'vip';
  for (const b of boxes) {
    const hov = st.hover?.kind === 'box' && st.hover.id === b.id;
    const m = b.glassMat;
    m.emissiveIntensity = vip && !b.sold ? (hov ? 0.9 : 0.35) : 0;
    m.color.set(!vip ? '#a9cbe6' : b.sold ? '#6d7177' : hov ? '#ff7a1a' : '#ffb07a');
    m.opacity = vip ? (b.sold ? 0.75 : hov ? 0.7 : 0.5) : 0.22;
  }
}

// ---------- camera flights ----------
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 6;
controls.maxDistance = 900;
controls.maxPolarAngle = 1.48;
controls.enabled = false;

const flight = { anim: null, target: new THREE.Vector3() };
// Views are framed for a landscape screen; on a tall phone widen the vertical
// angle so roughly the same width stays in shot.
let fovBase = 45;
function fitFov(base) {
  if (camera.aspect >= 1.15) return base;
  const k = Math.min(1.75, 1.15 / camera.aspect);
  return Math.min(82, (2 * Math.atan(Math.tan((base * Math.PI) / 360) * k) * 180) / Math.PI);
}
function applyFov() {
  camera.fov = fitFov(fovBase);
  camera.updateProjectionMatrix();
}
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

function flyTo(pos, target, { duration, fov = 45, lift = 0.12 } = {}) {
  controls.enabled = false;
  const from = camera.position.clone();
  const dist = from.distanceTo(pos);
  const dur = duration ?? Math.min(3.6, Math.max(1.4, 1.1 + dist / 160));
  const up = new THREE.Vector3(0, dist * lift, 0);
  return new Promise((resolve) => {
    flight.anim = {
      t0: performance.now(), dur: dur * 1000, resolve, fov0: fovBase, fov,
      p0: from, p1: from.clone().lerp(pos, 0.33).add(up), p2: from.clone().lerp(pos, 0.66).add(up.multiplyScalar(0.5)), p3: pos.clone(),
      a: flight.target.clone(), b: target.clone(),
    };
  });
}

function stepFlight(now) {
  const f = flight.anim;
  if (!f) return;
  const k = Math.min(1, (now - f.t0) / f.dur), e = ease(k), u = 1 - e;
  camera.position.set(0, 0, 0)
    .addScaledVector(f.p0, u * u * u).addScaledVector(f.p1, 3 * u * u * e)
    .addScaledVector(f.p2, 3 * u * e * e).addScaledVector(f.p3, e * e * e);
  flight.target.lerpVectors(f.a, f.b, e);
  fovBase = f.fov0 + (f.fov - f.fov0) * e;
  applyFov();
  camera.lookAt(flight.target);
  if (k >= 1) {
    flight.anim = null;
    f.resolve();
  }
}

const up = (y) => new THREE.Vector3(0, y, 0);
const VIEWS = {
  top: { pos: new THREE.Vector3(0, 640, 0.5), target: new THREE.Vector3(0, 0, 0) },
  overview: { pos: new THREE.Vector3(-40, 250, 270), target: new THREE.Vector3(0, 8, 0) },
};
function overviewView() {
  const k = camera.aspect < 0.8 ? 1.08 : 1;
  return { pos: VIEWS.overview.pos.clone().multiplyScalar(k), target: VIEWS.overview.target };
}
function standView(key) {
  const s = stands[key];
  return { pos: s.center.clone().addScaledVector(s.normal, -150).add(up(85)), target: s.center.clone().add(up(4)) };
}
function blockView(b) {
  const B = blocks[b];
  return { pos: B.center.clone().addScaledVector(B.normal, -40).add(up(20)), target: B.center.clone().add(up(-2)) };
}
function seatEye(i) {
  const p = seats.pos, n = seats.nrm;
  return new THREE.Vector3(p[i * 3] - n[i * 2] * 0.05, p[i * 3 + 1] + 1.2, p[i * 3 + 2] - n[i * 2 + 1] * 0.05);
}

// ---------- navigation ----------
function settle(target) {
  controls.target.copy(target);
  controls.update();
  controls.enabled = true;
}

async function goOverview() {
  const tk = ++st.token;
  Object.assign(st, { mode: 'overview', stand: null, block: null, hover: null });
  hideTicket(); repaint(); paintBoxes(); ui();
  const v = overviewView();
  await flyTo(v.pos, v.target);
  if (tk === st.token) settle(v.target);
}

async function goStand(key) {
  const tk = ++st.token;
  Object.assign(st, { mode: 'stand', stand: key, block: null, hover: null });
  hideTicket(); repaint(); paintBoxes(); ui();
  const v = standView(key);
  await flyTo(v.pos, v.target);
  if (tk === st.token) settle(v.target);
}

async function goBlock(b) {
  const tk = ++st.token;
  Object.assign(st, { mode: 'block', stand: blocks[b].stand, block: b, hover: null });
  hideTicket(); repaint(); paintBoxes(); ui();
  const v = blockView(b);
  await flyTo(v.pos, v.target);
  if (tk === st.token) settle(v.target);
}

async function goSeat(i) {
  const tk = ++st.token;
  const b = seats.block[i];
  Object.assign(st, { mode: 'seat', stand: blocks[b].stand, block: b, seat: i, box: -1, hover: null, kept: false });
  st.look = { yaw: 0, pitch: 0 };
  hideTicket(); hideTip(); repaint(); paintBoxes(); ui();
  st.eye = seatEye(i);
  st.lookTarget = new THREE.Vector3(st.eye.x * 0.12, 0, st.eye.z * 0.12);
  await flyTo(st.eye, st.lookTarget, { duration: 3.2, fov: 58, lift: 0.04 });
  if (tk !== st.token) return;
  showSeatTicket(i, snapshot());
}

function vipSide() {
  if (st.seat >= 0) return seats.pos[st.seat * 3 + 2] < 0 ? 'north' : 'south';
  return 'north';
}

async function goVip() {
  const tk = ++st.token;
  Object.assign(st, { mode: 'vip', hover: null, box: -1 });
  hideTicket(); repaint(); paintBoxes(); ui();
  const side = vipSide();
  const own = boxes.filter((b) => b.side === side);
  const c = own.reduce((v, b) => v.add(b.center), new THREE.Vector3()).divideScalar(own.length);
  const n = own[5].normal;
  const pos = c.clone().addScaledVector(n, -62).add(up(6));
  await flyTo(pos, c, { fov: 45 });
  if (tk === st.token) settle(c);
}

async function goBox(id) {
  const tk = ++st.token;
  const box = boxes[id];
  Object.assign(st, { mode: 'box', box: id, hover: null, kept: false });
  st.look = { yaw: 0, pitch: 0 };
  hideTicket(); hideTip(); paintBoxes(); repaint(); ui();
  st.eye = box.eye.clone();
  st.lookTarget = new THREE.Vector3(st.eye.x * 0.1, 2, st.eye.z * 0.1);
  await flyTo(st.eye, st.lookTarget, { duration: 2.6, fov: 62, lift: 0.03 });
  if (tk !== st.token) return;
  showBoxTicket(box, snapshot());
}

function back() {
  if (flight.anim && st.mode === 'intro') return;
  switch (st.mode) {
    case 'seat': return goBlock(st.block);
    case 'block': return goStand(st.stand);
    case 'stand': return goOverview();
    case 'vip': return st.seat >= 0 ? goSeat(st.seat) : goOverview();
    case 'box': return goVip();
    default: return undefined;
  }
}

// ---------- picking ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function seatAt(x, y) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(seats.shells, false)[0];
  if (!hit) return -1;
  const ti = hit.object.userData.tier, tier = TIERS[ti];
  const [d, t] = ringCoords(hit.point.x, hit.point.z);
  const row = Math.max(0, Math.min(tier.rows - 1, Math.floor((d - tier.d0) / tier.depth)));
  let u = (t - T0) % TAU;
  if (u < 0) u += TAU;
  const tb = seats.tierBounds[ti];
  let k = 0;
  while (k < tier.blocks - 1 && tb[k + 1] <= T0 + u) k++;
  const blk = blocks.find((b) => b.tier === ti && b.k === k);
  let best = -1, bd = Infinity;
  for (let i = blk.rowStart[row]; i < blk.rowStart[row + 1]; i++) {
    const dd = (seats.pos[i * 3] - hit.point.x) ** 2 + (seats.pos[i * 3 + 2] - hit.point.z) ** 2;
    if (dd < bd) { bd = dd; best = i; }
  }
  return bd < 4 ? best : (blk.rowStart[row] < blk.rowStart[row + 1] ? best : -1);
}

function boxAt(x, y) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(boxes.map((b) => b.hit), false)[0];
  return hit ? hit.object.userData.box : -1;
}

function hoverFor(x, y) {
  if (flight.anim) return null;
  if (st.mode === 'vip') {
    const b = boxAt(x, y);
    return b >= 0 ? { kind: 'box', id: b } : null;
  }
  if (!['overview', 'stand', 'block'].includes(st.mode)) return null;
  const i = seatAt(x, y);
  if (i < 0) return null;
  const b = seats.block[i], stand = blocks[b].stand;
  if (st.mode === 'overview' || stand !== st.stand) return { kind: 'stand', id: stand };
  if (st.mode === 'stand' || b !== st.block) return { kind: 'block', id: b };
  return { kind: 'seat', id: i };
}

const same = (a, b) => (a === b) || (a && b && a.kind === b.kind && a.id === b.id);

function setHover(h, x, y) {
  if (!same(h, st.hover)) {
    st.hover = h;
    repaint();
    paintBoxes();
  }
  canvas.style.cursor = h ? 'pointer' : '';
  if (h) showTip(h, x, y); else hideTip();
}

function activate(h) {
  if (!h) return;
  if (h.kind === 'stand') goStand(h.id);
  else if (h.kind === 'block') goBlock(h.id);
  else if (h.kind === 'seat' && !seats.sold[h.id]) goSeat(h.id);
  else if (h.kind === 'box' && !boxes[h.id].sold) goBox(h.id);
}

// ---------- pointer ----------
let down = null, pendingHover = null;
canvas.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, moved: false, type: e.pointerType, yaw: st.look.yaw, pitch: st.look.pitch };
});
canvas.addEventListener('pointermove', (e) => {
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true;
  if (down?.moved && (st.mode === 'seat' || st.mode === 'box') && !flight.anim) {
    st.look.yaw = Math.max(-1.3, Math.min(1.3, down.yaw - (e.clientX - down.x) * 0.004));
    st.look.pitch = Math.max(-0.6, Math.min(0.5, down.pitch + (e.clientY - down.y) * 0.004));
    applyLook();
    return;
  }
  if (e.pointerType === 'mouse' && !down?.moved) pendingHover = { x: e.clientX, y: e.clientY };
  else if (down?.moved) hideTip();
});
canvas.addEventListener('pointerup', (e) => {
  if (down && !down.moved) {
    stopTour();
    const h = hoverFor(e.clientX, e.clientY);
    if (down.type !== 'mouse' && !same(h, st.hover)) setHover(h, e.clientX, e.clientY); // first tap previews
    else activate(h);
  }
  down = null;
});
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !down) setHover(null); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { stopTour(); back(); } });

function applyLook() {
  const dir = st.lookTarget.clone().sub(st.eye);
  const yaw = Math.atan2(dir.x, dir.z) + st.look.yaw;
  const pitch = Math.asin(dir.y / dir.length()) + st.look.pitch;
  camera.lookAt(st.eye.x + Math.sin(yaw) * Math.cos(pitch), st.eye.y + Math.sin(pitch), st.eye.z + Math.cos(yaw) * Math.cos(pitch));
}

// ---------- tooltip ----------
const tip = $('tip');
function showTip(h, x, y) {
  let html = '';
  if (h.kind === 'stand') {
    const s = stands[h.id];
    html = `<b>${s.name}</b><span>from AED ${fmt(s.minPrice)}</span><small>${fmt(s.free)} seats left</small>`;
  } else if (h.kind === 'block') {
    const b = blocks[h.id];
    const range = b.free ? `AED ${fmt(b.minPrice)}${b.maxPrice > b.minPrice ? ' – ' + fmt(b.maxPrice) : ''}` : 'Sold out';
    html = `<b>Block ${b.number}</b><span>${range}</span><small>${TIERS[b.tier].name} · ${fmt(b.free)} left</small>`;
  } else if (h.kind === 'seat') {
    const i = h.id, b = blocks[seats.block[i]];
    html = `<b>Row ${seats.row[i]} · Seat ${seats.num[i]}</b>` +
      (seats.sold[i] ? '<span class="sold">Sold out</span>' : `<span>AED ${fmt(seats.price[i])}</span>`) +
      `<small>Block ${b.number} · Gate ${b.gate}</small>`;
  } else if (h.kind === 'box') {
    const b = boxes[h.id];
    html = `<b>Skybox ${b.num}</b>` + (b.sold ? '<span class="sold">Booked</span>' : `<span>AED ${fmt(b.price)} a seat</span>`) +
      '<small>8 seats · VIP entry</small>';
  }
  if (touch) {
    const closed = (h.kind === 'seat' && seats.sold[h.id]) || (h.kind === 'box' && boxes[h.id].sold);
    const go = { stand: 'See the blocks', block: 'See the seats', seat: 'Pick this seat', box: 'Choose this box' }[h.kind];
    if (!closed) html += `<button class="tip-go" type="button">${go} ›</button>`;
  }
  tip.innerHTML = html;
  tip.hidden = false;
  if (touch) return; // the sheet is placed by CSS
  const w = tip.offsetWidth, hh = tip.offsetHeight;
  tip.style.left = Math.min(innerWidth - w - 8, x + 16) + 'px';
  tip.style.top = Math.max(8, y - hh - 14) + 'px';
}
function hideTip() { tip.hidden = true; }
tip.addEventListener('click', (e) => {
  if (!e.target.closest('.tip-go')) return;
  stopTour();
  const h = st.hover;
  hideTip();
  activate(h);
});

// ---------- ticket ----------
const ticket = $('ticket');
function snapshot() {
  updateSeatDetail();
  renderer.render(scene, camera);
  const src = renderer.domElement, out = document.createElement('canvas');
  out.width = 480; out.height = 330;
  const ar = out.width / out.height;
  let sw = src.width, sh = sw / ar;
  if (sh > src.height) { sh = src.height; sw = sh * ar; }
  out.getContext('2d').drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.85);
}

function cheapestBox() {
  return Math.min(...boxes.filter((b) => !b.sold).map((b) => b.price));
}

function ticketHTML({ img, label, kicker, title, cells, price, priceNote, actions }) {
  return `
    <button class="t-close" data-act="close" aria-label="Close">×</button>
    <div class="t-view"><img src="${img}" alt="${label}"><span class="t-chip"><i></i>${label}</span></div>
    <div class="t-body">
      <small class="t-kicker">${kicker}</small>
      <h3>${title}</h3>
      <div class="t-cells">${cells.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>
      <div class="t-actions">${actions}</div>
    </div>
    <div class="t-stub"><small>AED</small><div class="bars"></div><b>${fmt(price)}</b><small>${priceNote}</small></div>
    <div class="t-stamp">HELD</div>`;
}

function showSeatTicket(i, img) {
  const b = blocks[seats.block[i]], s = stands[b.stand], price = seats.price[i];
  ticket.className = 'ticket';
  ticket.innerHTML = ticketHTML({
    img, label: 'Your view', kicker: `${s.name} · ${TIERS[b.tier].name}`, title: `Block ${b.number}`,
    cells: [['Row', seats.row[i]], ['Seat', seats.num[i]], ['Gate', b.gate]], price, priceNote: 'one seat',
    actions: `<button class="btn orange" data-act="upgrade">Upgrade +${fmt(cheapestBox() - price)} AED</button>
              <button class="btn link" data-act="keep">Keep my seat</button>`,
  });
  ticket.hidden = false;
}

function showBoxTicket(box, img) {
  ticket.className = 'ticket vip';
  ticket.innerHTML = ticketHTML({
    img, label: 'Your view from the box', kicker: 'VIP · Level 2', title: `Skybox ${box.num}`,
    cells: [['Seats', 8], ['Entry', 'VIP'], ['Stand', box.side === 'north' ? 'North' : 'South']], price: box.price, priceNote: 'a seat',
    actions: `<button class="btn orange" data-act="keep">Keep the box</button>
              ${st.seat >= 0 ? '<button class="btn link" data-act="seat">Back to my seat</button>' : ''}`,
  });
  ticket.hidden = false;
}

function hideTicket() { ticket.hidden = true; hideTip(); }

ticket.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  stopTour();
  if (act === 'close') back();
  else if (act === 'upgrade') goVip();
  else if (act === 'seat') goSeat(st.seat);
  else if (act === 'keep') {
    st.kept = true;
    ticket.classList.add('kept');
    e.target.textContent = 'Held for 10 minutes ✓';
    e.target.disabled = true;
  }
});

// ---------- header, breadcrumbs, hints ----------
const HINTS = touch ? {
  intro: 'Flying in…',
  overview: 'Tap a stand to see prices · drag to orbit · pinch to zoom',
  stand: 'Tap a block',
  block: 'Tap a seat · grey ones are sold',
  seat: 'Drag to look around from your seat',
  vip: 'Tap a skybox · grey glass is booked',
  box: 'Drag to look around the box',
} : {
  intro: 'Flying in…',
  overview: 'Hover a stand to see prices · click to go in · drag to orbit',
  stand: 'Pick a block',
  block: 'Pick a seat · grey ones are sold',
  seat: 'Drag to look around from your seat',
  vip: 'Pick a skybox · grey glass is booked',
  box: 'Drag to look around the box',
};
function ui() {
  const c = [{ label: 'Stadium', go: st.mode !== 'intro' ? goOverview : null }];
  const vipish = st.mode === 'vip' || st.mode === 'box';
  if (st.stand && !vipish) c.push({ label: stands[st.stand].name, go: () => goStand(st.stand) });
  if (st.block !== null && ['block', 'seat'].includes(st.mode)) c.push({ label: `Block ${blocks[st.block].number}`, go: () => goBlock(st.block) });
  if (st.mode === 'seat') c.push({ label: `Row ${seats.row[st.seat]} · Seat ${seats.num[st.seat]}` });
  if (st.mode === 'vip' || st.mode === 'box') c.push({ label: 'VIP boxes', go: goVip });
  if (st.mode === 'box') c.push({ label: `Skybox ${boxes[st.box].num}` });
  const nav = $('crumbs');
  nav.innerHTML = '';
  c.forEach((item, idx) => {
    const last = idx === c.length - 1;
    const el = document.createElement(last || !item.go ? 'span' : 'button');
    el.textContent = item.label;
    if (!last && item.go) el.onclick = () => { stopTour(); item.go(); };
    nav.append(el);
  });
  $('hint').textContent = HINTS[st.mode];
  nav.scrollLeft = nav.scrollWidth; // keep the current step in view on narrow screens
}

$('stats').textContent = `${fmt(seats.count)} seats · ${TIERS.length} tiers · ${boxes.length} skyboxes`;

// ---------- auto tour ----------
let touring = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function stopTour() {
  if (!touring) return;
  touring = false;
  $('tour').classList.remove('on');
}
async function tour() {
  if (touring) return stopTour();
  touring = true;
  $('tour').classList.add('on');
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  if (st.mode !== 'overview') await goOverview();
  if (!touring) return;
  const sk = pick(['north', 'south']);
  st.hover = { kind: 'stand', id: sk }; repaint();
  await sleep(900); if (!touring) return;
  await goStand(sk); if (!touring) return;
  const cands = stands[sk].blocks.filter((b) => blocks[b].tier === 1 && blocks[b].free > 50);
  const b = pick(cands);
  st.hover = { kind: 'block', id: b }; repaint();
  await sleep(900); if (!touring) return;
  await goBlock(b); if (!touring) return;
  const B = blocks[b], mr = Math.floor(TIERS[B.tier].rows * 0.4);
  let best = -1, score = Infinity;
  for (let i = B.start; i < B.end; i++) {
    if (seats.sold[i]) continue;
    const r0 = B.rowStart[seats.row[i] - 1], r1 = B.rowStart[seats.row[i]];
    const sc = Math.abs(seats.row[i] - 1 - mr) * 2 + Math.abs(i - (r0 + r1) / 2);
    if (sc < score) { score = sc; best = i; }
  }
  st.hover = { kind: 'seat', id: best }; repaint();
  await sleep(1000); if (!touring) return;
  await goSeat(best);
  stopTour();
}
$('tour').onclick = tour;

// ---------- loop ----------
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  applyFov();
}
addEventListener('resize', resize);
resize();

function roofTarget() {
  if (st.mode === 'seat' || st.mode === 'box') return 0.95;
  if (st.mode === 'block' && blocks[st.block].tier === 2) return 0.2;
  if (st.mode === 'stand' || st.mode === 'block' || st.mode === 'vip') return 0.55;
  return 0.88;
}

renderer.setAnimationLoop((now) => {
  stepFlight(now);
  if (controls.enabled) {
    controls.update();
    flight.target.copy(controls.target);
  }
  if (pendingHover && !down) {
    setHover(hoverFor(pendingHover.x, pendingHover.y), pendingHover.x, pendingHover.y);
    pendingHover = null;
  }
  const rm = S.roofMat;
  rm.opacity += (roofTarget() - rm.opacity) * 0.08;
  updateSeatDetail();
  renderer.render(scene, camera);
});

// ---------- intro: straight down from the sky ----------
camera.position.copy(VIEWS.top.pos);
flight.target.copy(VIEWS.top.target);
camera.lookAt(flight.target);
ui();
$('loading').classList.add('done');
setTimeout(async () => {
  const tk = st.token;
  const v = overviewView();
  await flyTo(v.pos, v.target, { duration: 4.2, lift: 0 });
  if (tk === st.token) {
    st.mode = 'overview';
    settle(v.target);
    ui();
  }
}, 500);

// Expose a tiny hook for automated checks.
window.__stadium = { scene, seatPixels, shadows: renderer.shadowMap.enabled, hoverFor, boxAt, flight, st, seats, blocks, boxes, goStand, goBlock, goSeat, goVip, goBox, goOverview, BOX_FLOOR };
