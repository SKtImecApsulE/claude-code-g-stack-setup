import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, { repeat = false, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// Pitch plus its grass margin: 124 x 86 m, 12 px per metre, FIFA markings.
export function pitchTexture() {
  const S = 12, W = 124, H = 86;
  const [c, g] = canvas(W * S, H * S);
  g.translate((W * S) / 2, (H * S) / 2);
  g.scale(S, S);
  const stripe = 105 / 18;
  for (let x = -W / 2, i = 0; x < W / 2; x += stripe, i++) {
    g.fillStyle = i % 2 ? '#3f8a31' : '#4b9a3a';
    g.fillRect(x, -H / 2, stripe + 0.05, H);
  }
  g.strokeStyle = 'rgba(255,255,255,.92)';
  g.fillStyle = 'rgba(255,255,255,.92)';
  g.lineWidth = 0.14;
  g.strokeRect(-52.5, -34, 105, 68);
  g.beginPath(); g.moveTo(0, -34); g.lineTo(0, 34); g.stroke();
  g.beginPath(); g.arc(0, 0, 9.15, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(0, 0, 0.25, 0, Math.PI * 2); g.fill();
  for (const s of [-1, 1]) {
    const gx = s * 52.5;
    g.strokeRect(Math.min(gx, gx - s * 16.5), -20.16, 16.5, 40.32);
    g.strokeRect(Math.min(gx, gx - s * 5.5), -9.16, 5.5, 18.32);
    const spot = gx - s * 11;
    g.beginPath(); g.arc(spot, 0, 0.22, 0, Math.PI * 2); g.fill();
    const a = Math.acos(5.5 / 9.15);
    g.beginPath();
    if (s < 0) g.arc(spot, 0, 9.15, -a, a);
    else g.arc(spot, 0, 9.15, Math.PI - a, Math.PI + a);
    g.stroke();
    for (const z of [-34, 34]) {
      g.beginPath();
      const start = s < 0 ? (z < 0 ? 0 : -Math.PI / 2) : (z < 0 ? Math.PI / 2 : Math.PI);
      g.arc(gx, z, 1, start, start + Math.PI / 2);
      g.stroke();
    }
  }
  return tex(c);
}

export function concreteTexture() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#c4beb4';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = 170 + Math.random() * 50;
    g.fillStyle = `rgba(${v},${v - 4},${v - 10},.35)`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  return tex(c, { repeat: true });
}

// Outer wall: white fins over dark glass.
export function facadeTexture() {
  const [c, g] = canvas(128, 512);
  g.fillStyle = '#41505d';
  g.fillRect(0, 0, 128, 512);
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, 'rgba(255,255,255,.18)');
  grd.addColorStop(1, 'rgba(0,0,0,.1)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 512);
  g.fillStyle = '#eceae4';
  g.fillRect(0, 0, 34, 512);
  for (let y = 0; y < 512; y += 128) g.fillRect(0, y, 128, 12);
  return tex(c, { repeat: true });
}

// LED boards: a strip of generic panels.
export function ledTexture() {
  const [c, g] = canvas(2048, 64);
  const panels = [
    ['#0b2a6b', '#ffffff', 'PARKSIDE ARENA'],
    ['#e8f0ff', '#0b2a6b', 'MATCHDAY'],
    ['#ff6a13', '#ffffff', 'PICK YOUR SEAT'],
    ['#101318', '#7cf0b0', 'GREEN PARK'],
  ];
  const w = 2048 / panels.length;
  g.font = 'bold 40px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  panels.forEach(([bg, fg, text], i) => {
    g.fillStyle = bg;
    g.fillRect(i * w, 0, w, 64);
    g.fillStyle = fg;
    g.fillText(text, i * w + w / 2, 34);
  });
  return tex(c, { repeat: true });
}

export function screenTexture() {
  const [c, g] = canvas(1024, 360);
  g.fillStyle = '#05070b';
  g.fillRect(0, 0, 1024, 360);
  const grd = g.createLinearGradient(0, 0, 1024, 0);
  grd.addColorStop(0, '#0d3b8f');
  grd.addColorStop(1, '#5a1a8f');
  g.fillStyle = grd;
  g.fillRect(16, 16, 992, 328);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.font = 'bold 120px system-ui, sans-serif';
  g.fillText('0  –  0', 512, 210);
  g.font = 'bold 44px system-ui, sans-serif';
  g.fillText('FINAL · KICK-OFF 18:00', 512, 300);
  return tex(c);
}

// Park ground: grass, plaza around the stadium, gravel ring, radial paths, a pond.
// `ring(d, t)` gives the stadium outline offset by d metres.
export function groundTexture(size, ring, plazaD, ringPathD, paths, pond) {
  const PX = 2048;
  const [c, g] = canvas(PX, PX);
  const k = PX / size;
  const X = (x) => (x + size / 2) * k;
  g.fillStyle = '#557f39';
  g.fillRect(0, 0, PX, PX);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * PX, y = Math.random() * PX, r = 10 + Math.random() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const light = Math.random() < 0.5;
    grd.addColorStop(0, light ? 'rgba(140,175,80,.22)' : 'rgba(40,70,30,.22)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const loop = (d) => {
    g.beginPath();
    for (let i = 0; i <= 360; i++) {
      const [x, z] = ring(d, (i / 360) * Math.PI * 2);
      i ? g.lineTo(X(x), X(z)) : g.moveTo(X(x), X(z));
    }
    g.closePath();
  };
  g.lineCap = 'round';
  g.strokeStyle = '#d6cbb0';
  for (const [x1, z1, x2, z2] of paths) {
    g.lineWidth = 7 * k;
    g.beginPath(); g.moveTo(X(x1), X(z1)); g.lineTo(X(x2), X(z2)); g.stroke();
  }
  loop(ringPathD);
  g.lineWidth = 6 * k;
  g.stroke();
  g.fillStyle = '#3e6f8c';
  g.strokeStyle = '#c9c1a8';
  g.lineWidth = 3 * k;
  g.beginPath();
  g.ellipse(X(pond.x), X(pond.z), pond.rx * k, pond.rz * k, 0.3, 0, Math.PI * 2);
  g.fill(); g.stroke();
  loop(plazaD);
  g.fillStyle = '#d3cec4';
  g.fill();
  loop(plazaD - 6);
  g.fillStyle = '#c8c2b6';
  g.fill();
  return tex(c);
}
