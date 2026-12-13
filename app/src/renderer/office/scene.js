// Ajan Ofisi · 3D ofis sahnesi ("opus" tasarımı); ilk web sürümünden taşındı (git geçmişinde).
// Veri sözleşmesi asıl uygulamayla aynı: app.js `window.officeActors = { project, actors: [...] }` bırakır,
// burası yalnız okur ve çizer. Her oyuncu: { id, kind: 'lead'|'agent', role, name, status, lines: [] }.
import * as THREE from 'three';
import EN from './scene-en.json';

// Metinler Türkçe yazılı; İngilizce seçiliyse karşılığı gösterilir.
const english = () => window.officeActors?.lang === 'en';
const tx = (s) => (english() ? (EN[s] ?? s) : s);

const $ = (id) => document.getElementById(id);
const host = $('scene');
const tagLayer = $('tags');
const cardEl = $('card');
const emptyEl = $('empty');

/* ---------------------------------------------------------------- yardımcılar */

function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const themeName = () =>
  document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.SphereGeometry(1, 28, 20),
  hemi: new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
  cone: new THREE.ConeGeometry(1, 1, 18),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 24),
  cyl8: new THREE.CylinderGeometry(1, 1, 1, 8),
  ring: new THREE.RingGeometry(0.4, 0.5, 48),
  disc: new THREE.CircleGeometry(1, 48),
  plane: new THREE.PlaneGeometry(1, 1),
};
const capsules = new Map();
const capsule = (r, len) => {
  const key = `${r}:${len}`;
  if (!capsules.has(key)) capsules.set(key, new THREE.CapsuleGeometry(r, len, 6, 16));
  return capsules.get(key);
};

const mats = new Map();
function std(color, rough = 0.75, metal = 0, extra = {}) {
  const key = `${color}:${rough}:${metal}:${JSON.stringify(extra)}`;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }));
  return mats.get(key);
}

function mesh(parent, geo, material, pos, scale, rot, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geo, material);
  if (pos) m.position.set(...pos);
  if (scale !== undefined) typeof scale === 'number' ? m.scale.setScalar(scale) : m.scale.set(...scale);
  if (rot) m.rotation.set(...rot);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}
const box = (parent, size, pos, material, rot, opts) => mesh(parent, G.box, material, pos, size, rot, opts);

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/* ---------------------------------------------------------------- dokular */

const clip = (g, text, max) => {
  let t = String(text);
  if (g.measureText(t).width <= max) return t;
  while (t && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
};

// Beyaz tahta: lead'in yapılacaklar listesi.
function drawWhiteboard(g, w, h, todos) {
  g.fillStyle = '#fbfbf8';
  g.fillRect(0, 0, w, h);
  g.font = `700 38px ${FONT}`;
  g.fillStyle = '#2b5fb4';
  g.fillText(tx('Yapılacaklar'), 28, 56);
  if (!todos.length) {
    g.font = `500 28px ${FONT}`;
    g.fillStyle = '#9a9a94';
    g.fillText(tx('Henüz liste yok'), 28, 140);
    return;
  }
  const done = todos.filter((t) => t.status === 'completed').length;
  g.font = `500 26px ${FONT}`;
  g.fillStyle = '#6b6b66';
  g.fillText(`${done}/${todos.length}`, w - 100, 56);
  // Liste uzunsa süren işin çevresi gösterilir.
  const busy = todos.findIndex((t) => t.status !== 'completed');
  const from = Math.max(0, Math.min(busy < 0 ? todos.length : busy - 1, todos.length - 6));
  todos.slice(from, from + 6).forEach((t, i) => {
    const y = 112 + i * 48;
    g.font = `${t.status === 'in_progress' ? 700 : 500} 28px ${FONT}`;
    g.fillStyle = t.status === 'completed' ? '#2f8f57' : t.status === 'in_progress' ? '#c0621b' : '#333';
    g.fillText(t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '▶' : '○', 28, y);
    g.fillText(clip(g, t.content, w - 110), 76, y);
  });
}

// Mantar pano: her ajanın görevi, durumuna göre sütunda.
function drawCork(g, w, h, tasks) {
  const r = rng(3);
  g.fillStyle = '#b98a5a';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = r() > 0.5 ? 'rgba(90,55,25,.25)' : 'rgba(240,200,150,.2)';
    g.fillRect(r() * w, r() * h, 2, 2);
  }
  const columns = [
    ['Sürüyor', ['running'], '#ffe36e'],
    ['Bekliyor', ['waiting', 'failed'], '#ff9fb2'],
    ['Bitti', ['completed'], '#b6f29a'],
  ];
  columns.forEach(([title, states, color], c) => {
    const x = 14 + c * 168;
    const list = tasks.filter((t) => states.includes(t.status));
    g.font = `700 22px ${FONT}`;
    g.fillStyle = '#3b2412';
    g.fillText(`${tx(title)}${list.length ? ` ${list.length}` : ''}`, x + 4, 36);
    list.slice(0, 3).forEach((t, k) => {
      const y = 54 + k * 92;
      g.fillStyle = color;
      g.fillRect(x, y, 148, 80);
      g.fillStyle = '#d33';
      g.beginPath();
      g.arc(x + 74, y + 8, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#2a1c10';
      g.font = `700 21px ${FONT}`;
      g.fillText(clip(g, t.name, 132), x + 8, y + 38);
      g.font = `500 17px ${FONT}`;
      g.fillText(clip(g, t.desc, 132), x + 8, y + 64);
    });
  });
}

// Sunucu dolabındaki küçük ekran: Git durumu.
function drawRackSign(g, w, h, git) {
  g.fillStyle = '#0c1117';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#7ee2a8';
  g.font = `700 34px ${FONT}`;
  g.fillText('git', 14, 42);
  g.font = `500 28px ${FONT}`;
  g.fillStyle = '#e6edf3';
  g.fillText(git ? clip(g, git.branch, w - 28) : tx('depo yok'), 14, 92);
  g.fillStyle = git?.count ? '#f0b04a' : '#8b949e';
  if (git) g.fillText(git.count ? `${git.count} ${tx('değişiklik')}` : tx('temiz'), 14, 134);
}

// Televizyondaki küçük oyun: kedi balık kovalıyor.
function drawTv(g, w, h, t) {
  g.fillStyle = t === null ? '#0b0d12' : '#1b2150';
  g.fillRect(0, 0, w, h);
  if (t === null) return;
  g.fillStyle = '#2f9e5b';
  g.fillRect(0, h - 34, w, 34);
  const jump = Math.abs(Math.sin(t * 3.2)) * 62;
  g.font = '44px sans-serif';
  g.fillText('🐈', 40, h - 38 - jump);
  for (let i = 0; i < 3; i++) g.fillText('🐟', w - ((t * 130 + i * 150) % (w + 60)), h - 40 - (i % 2) * 52);
  g.fillStyle = '#ffe36e';
  g.font = `700 22px ${FONT}`;
  g.fillText(`${tx('SKOR')} ${Math.floor(t * 7) % 10000}`, 14, 30);
}

const TEX = {
  tv: canvasTex(384, 216, (g, w, h) => drawTv(g, w, h, null)),
  wood: canvasTex(1024, 1024, (g, w, h) => {
    const r = rng(7);
    const rows = 16;
    const ph = h / rows;
    for (let row = 0; row < rows; row++) {
      let x = -r() * 300;
      while (x < w) {
        const len = 260 + r() * 340;
        const l = 52 + r() * 12;
        g.fillStyle = `hsl(${28 + r() * 6}, ${38 + r() * 10}%, ${l}%)`;
        g.fillRect(x, row * ph, len, ph);
        // damar
        g.globalAlpha = 0.18;
        for (let k = 0; k < 7; k++) {
          g.strokeStyle = r() > 0.5 ? '#6b4426' : '#f3d2a8';
          g.lineWidth = 1 + r() * 1.5;
          g.beginPath();
          const yy = row * ph + 6 + r() * (ph - 12);
          g.moveTo(x, yy);
          g.bezierCurveTo(x + len * 0.3, yy + (r() - 0.5) * 8, x + len * 0.6, yy + (r() - 0.5) * 8, x + len, yy);
          g.stroke();
        }
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(60,35,20,.55)';
        g.fillRect(x, row * ph, 2, ph);
        x += len;
      }
      g.fillStyle = 'rgba(60,35,20,.45)';
      g.fillRect(0, row * ph, w, 2);
    }
  }, [2, 1.5]),
  rug: canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#2f4f6f';
    g.beginPath();
    g.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = i % 2 ? '#e8d9b5' : '#c96f4a';
      g.lineWidth = 10;
      g.beginPath();
      g.arc(w / 2, h / 2, w / 2 - 22 - i * 30, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#e8d9b5';
    g.beginPath();
    g.arc(w / 2, h / 2, 26, 0, Math.PI * 2);
    g.fill();
  }),
  leadRug: canvasTex(512, 384, (g, w, h) => {
    g.fillStyle = '#4b4396';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9b46a';
    g.lineWidth = 8;
    g.strokeRect(18, 18, w - 36, h - 36);
    g.lineWidth = 3;
    g.strokeRect(36, 36, w - 72, h - 72);
    g.fillStyle = 'rgba(255,255,255,.06)';
    for (let x = 60; x < w - 60; x += 32) for (let y = 60; y < h - 60; y += 32) g.fillRect(x, y, 12, 12);
  }),
  whiteboard: canvasTex(768, 384, (g, w, h) => drawWhiteboard(g, w, h, [])),
  cork: canvasTex(512, 340, (g, w, h) => drawCork(g, w, h, [])),
  rackSign: canvasTex(256, 160, (g, w, h) => drawRackSign(g, w, h, null)),
  skyDay: canvasTex(512, 360, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#7fb6ec');
    sky.addColorStop(1, '#d9ecfb');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.85)';
    for (const [x, y, s] of [[90, 80, 1], [330, 60, 1.3], [430, 140, 0.8]]) {
      for (const [dx, dy, rr] of [[0, 0, 30], [28, -10, 34], [60, 2, 26], [30, 10, 30]]) {
        g.beginPath();
        g.arc(x + dx * s, y + dy * s, rr * s, 0, Math.PI * 2);
        g.fill();
      }
    }
    const r = rng(11);
    let x = 0;
    while (x < w) {
      const bw = 40 + r() * 60;
      const bh = 60 + r() * 140;
      g.fillStyle = `hsl(212, 25%, ${70 + r() * 10}%)`;
      g.fillRect(x, h - bh, bw - 4, bh);
      x += bw;
    }
  }),
  skyNight: canvasTex(512, 360, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0b1230');
    sky.addColorStop(1, '#2a2f5a');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    const r = rng(5);
    g.fillStyle = '#fff';
    for (let i = 0; i < 60; i++) g.fillRect(r() * w, r() * h * 0.5, 1.5, 1.5);
    g.fillStyle = '#f4efd2';
    g.beginPath();
    g.arc(420, 70, 26, 0, Math.PI * 2);
    g.fill();
    let x = 0;
    while (x < w) {
      const bw = 40 + r() * 60;
      const bh = 70 + r() * 150;
      g.fillStyle = '#141833';
      g.fillRect(x, h - bh, bw - 4, bh);
      for (let yy = h - bh + 10; yy < h - 8; yy += 14)
        for (let xx = x + 6; xx < x + bw - 12; xx += 10) {
          if (r() > 0.55) {
            g.fillStyle = r() > 0.2 ? '#ffd77a' : '#9fd3ff';
            g.fillRect(xx, yy, 5, 7);
          }
        }
      x += bw;
    }
  }),
};

function bubbleTex(symbol, color) {
  return canvasTex(128, 140, (g) => {
    g.shadowColor = 'rgba(0,0,0,.35)';
    g.shadowBlur = 8;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(64, 60, 50, 0, Math.PI * 2);
    g.moveTo(50, 104);
    g.lineTo(64, 132);
    g.lineTo(78, 104);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = color;
    g.beginPath();
    g.arc(64, 60, 42, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = `800 56px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(symbol, 64, 63);
  });
}
const BUBBLES = {
  waiting: bubbleTex('?', '#f0a030'),
  failed: bubbleTex('!', '#e0524c'),
  completed: bubbleTex('✓', '#2fa866'),
  idle: bubbleTex('z', '#8f8ae6'),
};

/* ---------------------------------------------------------------- renkler ve kediler */

export const STATE_COLOR = { running: '#3fbf75', waiting: '#f0a030', failed: '#e0524c', completed: '#9a9a95', idle: '#8f8ae6' };
const STATE_LABEL = { running: 'çalışıyor', waiting: 'izin bekliyor', failed: 'hata', completed: 'bitti', idle: 'boşta' };

// Her yazılımcı tipi: kürk deseni, kıyafet, aksesuar, masa eşyası ve duruşla ayrılır.
const CATS = {
  lead: {
    cat: 'Paşa', breed: 'sarman Maine Coon', look: 'lacivert ceket, altın taç, geniş yönetici masası',
    fur: 0xe08a3c, belly: 0xfbe6c8, ear: 0xd0772c, eye: 0x52b36a, outfit: 0x26345f, accent: 0xd9b343,
    chair: 0x4b3f9e, scale: 1.14, lean: -0.04, stripes: 0xb5621f,
  },
  backend: {
    cat: 'Kömür', breed: 'kara kedi', look: 'yeşil kapüşonlu, kulaklık, kasası yanıp sönen bilgisayar',
    fur: 0x26272c, belly: 0x3a3b42, ear: 0x26272c, eye: 0xd8e04a, outfit: 0x1d7a58, accent: 0x9ff2c8,
    chair: 0x1b5a44, scale: 1, lean: 0.2,
  },
  frontend: {
    cat: 'Pamuk', breed: 'beyaz Van kedisi', look: 'pembe bere, yuvarlak gözlük, çizim tableti',
    fur: 0xf6f3ee, belly: 0xffffff, ear: 0xf6f3ee, eye: 0x4a8fe0, eye2: 0xe0b23a, outfit: 0xd4537e, accent: 0xff9fc0,
    chair: 0x9c3a5f, scale: 0.96, lean: 0.04,
  },
  test: {
    cat: 'Duman', breed: 'gri tekir', look: 'beyaz laboratuvar önlüğü, sarı gözlük, not panosu, böcek kavanozu',
    fur: 0x8e9198, belly: 0xd9dadd, ear: 0x7b7e85, eye: 0xe0a03a, outfit: 0xf1f3f6, accent: 0x378add,
    chair: 0x24548f, scale: 0.98, lean: 0.12, stripes: 0x55585f,
  },
  codex: {
    cat: 'Siyam', breed: 'Siyam kedisi', look: 'siyah balıkçı yaka, turkuaz vizör, terminal açık dizüstü',
    fur: 0xeadcc6, belly: 0xf3e9d8, ear: 0x4a3428, eye: 0x5aa8ff, outfit: 0x1b1d22, accent: 0x19c39a,
    chair: 0x2b2e35, scale: 1, lean: 0, points: 0x4a3428,
  },
  agy: {
    cat: 'Cimcime', breed: 'üç renkli kedi', look: 'pervaneli şapka, turuncu ceket, havada süzülür',
    fur: 0xfbf6ee, belly: 0xffffff, ear: 0xe0893a, eye: 0x6ad06a, outfit: 0xe8710a, accent: 0x4285f4,
    chair: 0xa04e12, scale: 0.94, lean: -0.06, calico: true,
  },
  other: {
    cat: 'Tekir', breed: 'kahverengi tekir', look: 'gri kazak',
    fur: 0xa57b52, belly: 0xe8d6c0, ear: 0x8c6440, eye: 0x6aa84f, outfit: 0x6b6f7a, accent: 0xcfd3db,
    chair: 0x444851, scale: 0.97, lean: 0.06, stripes: 0x6d4c2f,
  },
};
export const ROLE_COLOR = { lead: '#7a6ff0', backend: '#1d9e75', frontend: '#d4537e', test: '#378add', codex: '#14a37f', agy: '#e8710a', other: '#888' };
const spec = (role) => CATS[role] ?? CATS.other;

function makeCat(role) {
  const s = spec(role);
  const fur = std(s.fur, 0.95);
  const belly = std(s.belly, 0.95);
  const outfit = std(s.outfit, 0.8);
  const accent = std(s.accent, 0.5, 0.2);
  const pointsMat = std(s.points ?? s.fur, 0.95);
  const pink = std(0xf29aa8, 0.6);
  const dark = std(0x16161a, 0.35);

  const root = new THREE.Group();
  const rig = new THREE.Group();
  rig.scale.setScalar(s.scale);
  root.add(rig);
  const body = new THREE.Group();
  rig.add(body);

  // gövde (kıyafet) ve göğüs tüyü
  mesh(body, capsule(0.2, 0.2), outfit, [0, 0.56, 0], [1, 1, 0.84]);
  mesh(body, G.sphere, belly, [0, 0.74, 0.1], [0.11, 0.08, 0.07]);

  // baş
  const head = new THREE.Group();
  head.position.set(0, 0.98, 0.01);
  body.add(head);
  mesh(head, G.sphere, fur, [0, 0, 0], [0.29, 0.25, 0.26]);
  for (const sx of [-1, 1]) mesh(head, G.sphere, fur, [sx * 0.17, -0.08, 0.05], [0.12, 0.1, 0.11]);
  if (s.stripes) {
    const st = std(s.stripes, 0.95);
    for (const [x, rz] of [[-0.07, 0.25], [0, 0], [0.07, -0.25]]) box(head, [0.025, 0.11, 0.03], [x, 0.17, 0.17], st, [-0.6, 0, rz]);
  }
  if (s.calico) {
    mesh(head, G.sphere, std(0xe0893a, 0.95), [-0.13, 0.08, 0.09], [0.13, 0.12, 0.13]);
    mesh(head, G.sphere, std(0x2b2b2b, 0.95), [0.15, 0.1, -0.02], [0.12, 0.12, 0.12]);
  }
  const ears = [];
  for (const sx of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(sx * 0.15, 0.16, -0.01);
    ear.rotation.z = -sx * 0.32;
    head.add(ear);
    const earMat = s.calico ? std(sx < 0 ? 0xe0893a : 0x2b2b2b, 0.95) : std(s.ear, 0.95);
    mesh(ear, G.cone, earMat, [0, 0.08, 0], [0.085, 0.17, 0.06]);
    mesh(ear, G.cone, pink, [0, 0.065, 0.028], [0.05, 0.11, 0.02]);
    ears.push(ear);
  }
  // ağız, burun, bıyık
  mesh(head, G.sphere, s.points ? pointsMat : belly, [0, -0.085, 0.2], [0.11, 0.075, 0.08]);
  mesh(head, G.sphere, pink, [0, -0.04, 0.272], [0.028, 0.02, 0.02]);
  box(head, [0.006, 0.03, 0.006], [0, -0.07, 0.275], dark);
  const whisker = std(s.fur === 0x26272c ? 0xbdbdc2 : 0x5b5450, 0.6);
  for (const sx of [-1, 1])
    for (const k of [0, 1]) box(head, [0.2, 0.006, 0.006], [sx * 0.19, -0.07 - k * 0.025, 0.21], whisker, [0, -sx * 0.25, sx * (k ? -0.12 : 0.08)], { cast: false });
  // gözler
  const eyes = new THREE.Group();
  head.add(eyes);
  for (const sx of [-1, 1]) {
    const e = new THREE.Group();
    e.position.set(sx * 0.1, 0.0, 0.222);
    eyes.add(e);
    const iris = sx > 0 && s.eye2 ? s.eye2 : s.eye;
    mesh(e, G.sphere, std(iris, 0.3), [0, 0, 0], [0.055, 0.065, 0.03]);
    mesh(e, G.sphere, std(0x0d0d10, 0.2), [0, 0, 0.022], [0.024, 0.05, 0.012]);
    mesh(e, G.sphere, std(0xffffff, 0.2, 0, { emissive: 0xffffff, emissiveIntensity: 0.6 }), [-0.015, 0.025, 0.03], 0.013, null, { cast: false });
  }

  // kollar ve bacaklar (pivot omuz/kalçada)
  const limb = (x, y, cls) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    body.add(p);
    if (cls === 'arm') {
      mesh(p, capsule(0.065, 0.12), outfit, [0, -0.1, 0]);
      mesh(p, G.sphere, s.points ? pointsMat : fur, [0, -0.23, 0.01], [0.07, 0.07, 0.075]);
    } else {
      mesh(p, capsule(0.075, 0.1), s.points ? pointsMat : fur, [0, -0.12, 0]);
      mesh(p, G.sphere, s.points ? pointsMat : belly, [0, -0.29, 0.04], [0.08, 0.06, 0.11]);
    }
    return p;
  };
  const arms = [-1, 1].map((sx) => limb(sx * 0.215, 0.73, 'arm'));
  const legs = [-1, 1].map((sx) => limb(sx * 0.1, 0.36, 'leg'));

  // kuyruk: zincir
  const tail = [];
  let link = new THREE.Group();
  link.position.set(0, 0.36, -0.15);
  link.rotation.x = -1.1;
  body.add(link);
  for (let i = 0; i < 7; i++) {
    const tipMat = (s.points || s.calico) && i > 3 ? (s.points ? pointsMat : std(0x2b2b2b, 0.95)) : s.stripes && i % 2 ? std(s.stripes, 0.95) : fur;
    mesh(link, capsule(0.052 - i * 0.004, 0.06), tipMat, [0, 0.05, 0]);
    tail.push(link);
    const next = new THREE.Group();
    next.position.set(0, 0.095, 0);
    link.add(next);
    link = next;
  }

  // aksesuarlar
  const extra = {};
  if (role === 'lead') {
    const crown = new THREE.Group();
    crown.position.set(0.02, 0.24, -0.01);
    crown.rotation.z = -0.12;
    head.add(crown);
    const gold = std(0xe7c14a, 0.25, 0.85);
    mesh(crown, new THREE.CylinderGeometry(0.11, 0.1, 0.07, 24, 1, true), gold, [0, 0, 0]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      mesh(crown, G.cone, gold, [Math.sin(a) * 0.1, 0.06, Math.cos(a) * 0.1], [0.025, 0.06, 0.025]);
    }
    mesh(crown, G.sphere, std(0xd0304a, 0.2, 0.1, { emissive: 0x500010 }), [0, 0.005, 0.11], 0.022);
    // yaka ve kravat
    for (const sx of [-1, 1]) box(body, [0.08, 0.2, 0.03], [sx * 0.07, 0.66, 0.165], std(0x1a2447, 0.8), [0.15, 0, sx * 0.35]);
    box(body, [0.05, 0.2, 0.02], [0, 0.6, 0.178], accent, [0.12, 0, 0]);
  } else if (role === 'backend') {
    mesh(head, G.sphere, outfit, [0, -0.04, -0.12], [0.3, 0.26, 0.2]);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.022, 8, 28, Math.PI), std(0x2a2d33, 0.4, 0.3));
    band.position.set(0, 0.02, 0);
    head.add(band);
    for (const sx of [-1, 1]) {
      mesh(head, G.cyl, std(0x2a2d33, 0.4, 0.3), [sx * 0.29, 0.0, 0], [0.075, 0.06, 0.075], [0, 0, Math.PI / 2]);
      mesh(head, G.cyl, std(0x3fe0a0, 0.3, 0, { emissive: 0x1fbf80, emissiveIntensity: 1.2 }), [sx * 0.322, 0.0, 0], [0.04, 0.01, 0.04], [0, 0, Math.PI / 2], { cast: false });
    }
    // kapüşon ipleri
    for (const sx of [-1, 1]) box(body, [0.012, 0.12, 0.012], [sx * 0.05, 0.66, 0.175], std(0xe8e8e8, 0.8));
  } else if (role === 'frontend') {
    const beret = new THREE.Group();
    beret.position.set(0.05, 0.215, -0.01);
    beret.rotation.z = -0.3;
    head.add(beret);
    mesh(beret, G.sphere, std(0xe0457a, 0.85), [0, 0, 0], [0.22, 0.06, 0.21]);
    mesh(beret, G.cyl, std(0xe0457a, 0.85), [0, 0.065, 0], [0.012, 0.04, 0.012]);
    const frame = std(0x3a2a2a, 0.3, 0.4);
    for (const sx of [-1, 1]) {
      const g = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.01, 8, 24), frame);
      g.position.set(sx * 0.1, 0.0, 0.258);
      head.add(g);
    }
    box(head, [0.07, 0.01, 0.01], [0, 0.01, 0.262], frame);
  } else if (role === 'test') {
    // önlük yakası ve cep kalemi
    for (const sx of [-1, 1]) box(body, [0.08, 0.18, 0.03], [sx * 0.08, 0.66, 0.16], std(0xdfe3ea, 0.8), [0.15, 0, sx * 0.4]);
    box(body, [0.02, 0.1, 0.02], [0.1, 0.6, 0.18], accent);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.018, 8, 32), std(0x333333, 0.7));
    strap.rotation.x = Math.PI / 2 - 0.35;
    strap.position.set(0, 0.1, 0);
    head.add(strap);
    for (const sx of [-1, 1]) mesh(head, G.cyl, std(0xffd84a, 0.15, 0.1, { transparent: true, opacity: 0.85, emissive: 0x4a3a00 }), [sx * 0.085, 0.13, 0.2], [0.065, 0.04, 0.065], [Math.PI / 2 - 0.5, 0, 0]);
    // not panosu (sol pati)
    const clip = new THREE.Group();
    clip.position.set(0, -0.24, 0.08);
    clip.rotation.x = 0.3;
    arms[0].add(clip);
    box(clip, [0.2, 0.26, 0.02], [0, 0, 0], std(0x8a5a32, 0.7));
    box(clip, [0.17, 0.21, 0.005], [0, -0.01, 0.012], std(0xffffff, 0.9));
    box(clip, [0.08, 0.03, 0.02], [0, 0.12, 0.01], std(0xb0b4ba, 0.3, 0.8));
    extra.clip = clip;
  } else if (role === 'codex') {
    mesh(body, G.cyl, outfit, [0, 0.8, 0], [0.13, 0.1, 0.12]);
    box(head, [0.34, 0.075, 0.04], [0, 0.005, 0.25], std(0x0b0f12, 0.1, 0.6, { emissive: 0x0a6b55, emissiveIntensity: 0.9 }));
    box(head, [0.34, 0.008, 0.045], [0, -0.03, 0.252], std(0x19c39a, 0.3, 0, { emissive: 0x19c39a, emissiveIntensity: 2 }), null, { cast: false });
  } else if (role === 'agy') {
    const hat = new THREE.Group();
    hat.position.set(0, 0.17, 0);
    head.add(hat);
    [0x4285f4, 0xea4335, 0xfbbc05, 0x34a853].forEach((c, i) => {
      const q = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8, (i * Math.PI) / 2, Math.PI / 2, 0, Math.PI / 2), std(c, 0.6));
      q.scale.set(1.05, 0.8, 1.05);
      q.castShadow = true;
      hat.add(q);
    });
    mesh(hat, G.cyl, std(0x888888, 0.3, 0.8), [0, 0.2, 0], [0.012, 0.08, 0.012]);
    const prop = new THREE.Group();
    prop.position.set(0, 0.245, 0);
    hat.add(prop);
    box(prop, [0.32, 0.01, 0.05], [0, 0, 0], std(0xea4335, 0.5), [0.25, 0, 0]);
    box(prop, [0.05, 0.01, 0.32], [0, 0, 0], std(0xfbbc05, 0.5), [0, 0, 0.25]);
    extra.prop = prop;
    box(body, [0.06, 0.24, 0.02], [0, 0.6, 0.168], accent);
  }

  // durum işaretleri: ayak altında halka, baş üstünde balon
  const ring = new THREE.Mesh(G.ring, new THREE.MeshBasicMaterial({ color: 0x3fbf75, transparent: true, opacity: 0.7, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  ring.scale.setScalar(1.1);
  root.add(ring);
  const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: BUBBLES.waiting, depthTest: false, transparent: true }));
  bubble.scale.set(0.5, 0.55, 1);
  bubble.renderOrder = 10;
  bubble.visible = false;
  root.add(bubble);

  root.traverse((o) => (o.userData.catRoot = root));
  return { root, rig, body, head, eyes, ears, arms, legs, tail, ring, bubble, extra, spec: s };
}

/* ---------------------------------------------------------------- mobilya */

const WOOD = () => std(0xc89f72, 0.55);
const METAL = () => std(0x30333a, 0.35, 0.7);

function chair(parent, color, big = false) {
  const g = new THREE.Group();
  parent.add(g);
  const fabric = std(color, 0.9);
  const black = std(0x1e1f23, 0.5, 0.3);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    box(g, [0.05, 0.03, 0.32], [Math.sin(a) * 0.16, 0.07, Math.cos(a) * 0.16], black, [0, a, 0]);
    mesh(g, G.sphere, black, [Math.sin(a) * 0.3, 0.035, Math.cos(a) * 0.3], 0.035);
  }
  mesh(g, G.cyl, std(0x9a9da5, 0.25, 0.9), [0, 0.25, 0], [0.025, 0.35, 0.025]);
  const w = big ? 0.62 : 0.52;
  box(g, [w, 0.09, 0.5], [0, 0.45, 0], fabric);
  box(g, [w - 0.04, big ? 0.72 : 0.54, 0.07], [0, big ? 0.88 : 0.8, -0.27], fabric, [-0.1, 0, 0]);
  box(g, [0.05, 0.3, 0.04], [0, 0.56, -0.25], black);
  for (const sx of [-1, 1]) {
    box(g, [0.04, 0.16, 0.04], [sx * (w / 2 + 0.02), 0.56, 0], black);
    box(g, [0.06, 0.03, 0.26], [sx * (w / 2 + 0.02), 0.64, 0.02], black);
  }
  return g;
}

function plant(parent, [x, z], size = 1, seed = 1) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(size);
  parent.add(g);
  mesh(g, new THREE.CylinderGeometry(0.22, 0.17, 0.42, 20), std(0xe9e4da, 0.6), [0, 0.21, 0]);
  mesh(g, G.cyl, std(0x3b2a1e, 1), [0, 0.41, 0], [0.2, 0.02, 0.2]);
  const r = rng(seed);
  const leaf = [std(0x2f7d46, 0.8), std(0x3f9a56, 0.8), std(0x276b3b, 0.8)];
  mesh(g, G.cyl, std(0x5a3f28, 0.9), [0, 0.52, 0], [0.025, 0.22, 0.025]);
  mesh(g, G.sphere, leaf[0], [0, 0.74, 0], [0.22, 0.24, 0.22]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + r() * 0.5;
    const d = 0.1 + r() * 0.13;
    const size = 0.09 + r() * 0.07;
    mesh(g, G.sphere, leaf[i % 3], [Math.sin(a) * d, 0.62 + r() * 0.42, Math.cos(a) * d], size);
  }
  return g;
}

function deskUnit(parent, { x, z }, opts = {}) {
  const wide = opts.wide ?? 1.5;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);
  box(g, [wide, 0.05, 0.76], [0, 0.74, 0], opts.top ?? WOOD());
  for (const sx of [-1, 1]) {
    box(g, [0.05, 0.72, 0.05], [sx * (wide / 2 - 0.08), 0.36, -0.3], METAL());
    box(g, [0.05, 0.72, 0.05], [sx * (wide / 2 - 0.08), 0.36, 0.3], METAL());
    box(g, [0.05, 0.05, 0.62], [sx * (wide / 2 - 0.08), 0.06, 0], METAL());
  }
  box(g, [wide - 0.2, 0.32, 0.02], [0, 0.5, 0.3], std(0xdedad2, 0.9));
  // klavye ve fare
  box(g, [0.46, 0.025, 0.15], [0.05, 0.775, -0.2], std(0x2a2c31, 0.5));
  box(g, [0.43, 0.012, 0.12], [0.05, 0.792, -0.2], std(0xd8d9dd, 0.6), null, { cast: false });
  mesh(g, G.sphere, std(0x2a2c31, 0.4), [0.38, 0.78, -0.18], [0.035, 0.018, 0.055]);
  // monitör: kedinin sağ önünde, kediye dönük (kamera yüzleri görsün)
  const mon = new THREE.Group();
  mon.position.set(-wide / 2 + 0.42, 0.765, 0.12);
  mon.rotation.y = Math.atan2(0.38, -0.92) + Math.PI;
  g.add(mon);
  box(mon, [0.2, 0.015, 0.14], [0, 0, 0], METAL());
  box(mon, [0.04, 0.3, 0.03], [0, 0.15, 0.03], METAL());
  box(mon, [0.66, 0.4, 0.035], [0, 0.42, 0], std(0x1c1d21, 0.4, 0.3));
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 256;
  screenCanvas.height = 160;
  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  screen.scale.set(0.62, 0.36, 1);
  screen.position.set(0, 0.42, -0.019);
  screen.rotation.y = Math.PI;
  mon.add(screen);
  const logo = new THREE.Mesh(G.disc, new THREE.MeshBasicMaterial({ color: 0x333333, toneMapped: false }));
  logo.scale.setScalar(0.05);
  logo.position.set(0, 0.45, 0.019);
  mon.add(logo);
  const seat = chair(g, opts.chair ?? 0x50545e, opts.big);
  seat.position.set(0, 0, -SEAT);
  const scr = { canvas: screenCanvas, tex: screenTex, line: 0, last: 0, mode: 'off' };
  drawScreen(scr, 'off', '#000', 0);
  return { group: g, seat, screen: scr, logo, props: null };
}

function drawScreen(scr, mode, color, t) {
  const g = scr.canvas.getContext('2d');
  const { width: w, height: h } = scr.canvas;
  g.fillStyle = mode === 'off' ? '#0c0d10' : '#12151c';
  g.fillRect(0, 0, w, h);
  scr.tex.needsUpdate = true;
  if (mode === 'off') return;
  g.fillStyle = color;
  g.fillRect(0, 0, w, 10);
  if (mode === 'waiting' || mode === 'failed') {
    g.fillStyle = mode === 'waiting' ? '#f0a030' : '#e0524c';
    g.font = `800 64px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(mode === 'waiting' ? '?' : '!', w / 2, h / 2 + 26);
    g.textAlign = 'start';
  } else {
    const r = rng(scr.line);
    for (let i = 0; i < 11; i++) {
      const ind = Math.floor(r() * 4) * 12;
      let x = 10 + ind;
      const y = 22 + i * 12;
      const parts = 1 + Math.floor(r() * 3);
      for (let k = 0; k < parts; k++) {
        const len = 16 + r() * 60;
        g.fillStyle = ['#7aa2f7', '#9ece6a', '#e0af68', '#bb9af7', '#c0caf5'][Math.floor(r() * 5)];
        g.fillRect(x, y, Math.min(len, w - x - 8), 5);
        x += len + 6;
      }
    }
    if (mode === 'running' && Math.floor(t * 3) % 2) {
      g.fillStyle = '#ffffff';
      g.fillRect(12 + ((scr.line * 13) % 160), 22 + 10 * 12, 6, 8);
    }
  }
  scr.tex.needsUpdate = true;
}

function deskProps(role) {
  const g = new THREE.Group();
  const s = spec(role);
  const mug = (x, z, c) => {
    mesh(g, G.cyl, std(c, 0.5), [x, 0.82, z], [0.045, 0.1, 0.045]);
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.01, 6, 12), std(c, 0.5));
    h.position.set(x + 0.05, 0.82, z);
    g.add(h);
  };
  if (role === 'backend') {
    // kasa ve enerji içeceği
    box(g, [0.22, 0.5, 0.48], [0.62, 0.25, 0.05], std(0x1b1c20, 0.4, 0.4));
    const led = box(g, [0.01, 0.36, 0.02], [0.508, 0.28, 0.25], std(0x3fe0a0, 0.3, 0, { emissive: 0x3fe0a0, emissiveIntensity: 2 }), null, { cast: false });
    led.userData.blink = true;
    mesh(g, G.cyl, std(0x1db86c, 0.3, 0.6), [0.55, 0.83, 0.1], [0.035, 0.13, 0.035]);
  } else if (role === 'frontend') {
    box(g, [0.36, 0.015, 0.26], [0.45, 0.775, 0.05], std(0x2b2b30, 0.4));
    box(g, [0.3, 0.005, 0.2], [0.45, 0.785, 0.05], std(0x5b6170, 0.3, 0, { emissive: 0x24304a }));
    mesh(g, G.cyl, std(0xffffff, 0.4), [0.52, 0.8, -0.12], [0.008, 0.16, 0.008], [0, 0, Math.PI / 2.4]);
    ['#ff5c8a', '#ffd23f', '#3ec1d3', '#7a5cff'].forEach((c, i) =>
      box(g, [0.06, 0.008, 0.06], [0.18 + i * 0.07, 0.772, 0.28], std(new THREE.Color(c).getHex(), 0.6)),
    );
    mesh(g, G.cyl, std(0xd9a066, 0.8), [0.66, 0.81, 0.28], [0.05, 0.08, 0.05]);
    mesh(g, capsule(0.035, 0.08), std(0x4c9a55, 0.7), [0.66, 0.91, 0.28]);
  } else if (role === 'test') {
    for (let i = 0; i < 4; i++) box(g, [0.24, 0.012, 0.32], [0.5, 0.775 + i * 0.013, 0.08], std(i % 2 ? 0xf4f4f0 : 0xe8e8e2, 0.9), [0, 0.1 * i, 0]);
    mesh(g, G.cyl, std(0xcfe8ff, 0.05, 0, { transparent: true, opacity: 0.45 }), [0.66, 0.86, 0.25], [0.07, 0.18, 0.07]);
    mesh(g, G.cyl, std(0x888888, 0.3, 0.8), [0.66, 0.96, 0.25], [0.075, 0.02, 0.075]);
    mesh(g, G.sphere, std(0x2a2a2a, 0.5), [0.66, 0.83, 0.25], [0.035, 0.025, 0.045]);
    box(g, [0.01, 0.25, 0.01], [-0.66, 0.89, 0.3], std(0xdddddd, 0.4));
    box(g, [0.14, 0.09, 0.005], [-0.59, 0.97, 0.3], std(0x2fa866, 0.6));
  } else if (role === 'codex') {
    const lap = new THREE.Group();
    lap.position.set(0.45, 0.77, 0.08);
    lap.rotation.y = -0.4;
    g.add(lap);
    box(lap, [0.4, 0.02, 0.28], [0, 0, 0], std(0x9aa0a8, 0.3, 0.8));
    box(lap, [0.4, 0.26, 0.015], [0, 0.13, 0.14], std(0x9aa0a8, 0.3, 0.8), [0.25, 0, 0]);
    box(lap, [0.36, 0.22, 0.004], [0, 0.13, 0.13], std(0x0b1512, 0.2, 0, { emissive: 0x0f4f3c, emissiveIntensity: 1.2 }), [0.25, 0, 0], { cast: false });
    mug(0.66, -0.2, 0x1b1d22);
  } else if (role === 'agy') {
    const orb = mesh(g, G.sphere, std(0x8ab4ff, 0.1, 0.2, { emissive: 0x2a5cd6, emissiveIntensity: 0.9 }), [0.5, 1.0, 0.15], 0.07);
    orb.userData.float = true;
    mesh(g, G.cyl, std(0x333333, 0.4, 0.6), [0.5, 0.78, 0.15], [0.07, 0.02, 0.07]);
    mug(0.66, -0.15, 0xe8710a);
  } else {
    mug(0.6, -0.1, s.outfit);
  }
  return g;
}

/* ---------------------------------------------------------------- oda düzeni */

const SEAT = 0.7; // sandalye merkezinin masa merkezine uzaklığı
const DOOR_X = 6.4;
const DOOR_OUT = new THREE.Vector3(DOOR_X, 0, -7.2);
const DOOR_IN = new THREE.Vector3(DOOR_X, 0, -5.3);
const SLOTS = [
  { x: -1.4, z: -2.3 }, { x: 1.5, z: -2.3 }, { x: 4.3, z: -2.3 },
  { x: -1.4, z: 1.7 }, { x: 1.5, z: 1.7 }, { x: 4.3, z: 1.7 },
];
const LEAD_DESK = { x: -5.5, z: -3.2 };

// İşi biten ajan molaya çıkar. Her yerin yolu ön koridordan (z=2.8) başlar.
const v3 = (x, z) => new THREE.Vector3(x, 0, z);
const LANE = 2.8;
const spot = (type, yaw, ...points) => ({ type, yaw, via: points.map(([x, z]) => v3(x, z)), sit: type === 'sofa' || type === 'stool' || type === 'bed' || type === 'desk' });
const sofaSpot = (x) => spot('sofa', 0, [2.7, LANE], [2.7, 4.4], [x, 4.4], [x, 3.68]);
const standSpot = (x, z, yaw) => spot('stand', yaw, [x, LANE], [x, z]);
const toTable = (x, z) => Math.atan2(-3.6 - x, 4.2 - z);
const SPOTS = [
  sofaSpot(3.95), sofaSpot(4.7), sofaSpot(5.45),
  spot('stool', toTable(-2.93, 3.33), [-2.6, LANE], [-2.93, 3.33]),
  spot('stool', toTable(-3.17, 5.21), [-1.9, LANE], [-1.9, 5.21], [-3.17, 5.21]),
  spot('stool', toTable(-4.69, 4.07), [-5.4, LANE], [-5.4, 4.07], [-4.69, 4.07]),
  standSpot(-1.2, 3.9, 0.3), standSpot(0.2, 3.6, 0.5), standSpot(1.5, 4.3, 0.2), standSpot(-0.4, 5.1, 0.1),
  spot('bed', 0.4, [6.8, LANE], [6.8, 3.1]),
  spot('tree', Math.PI / 2, [6.55, LANE], [6.55, 5.2]),
];
const COFFEE = spot('coffee', -Math.PI / 2, [-6.9, LANE], [-6.9, 2.9]);

const BREAKS = {
  coffee: { at: ['sofa', 'stool', 'stand'], label: 'kahve molası', lines: ['☕ Mis gibi koktu', '☕ Üçüncü fincan, sorun yok', '😌 Beş dakika mola'] },
  phone: { at: ['sofa', 'stool', 'stand'], label: 'telefonda', lines: ['📱 Bir video daha…', '😹 Kedi videosu!', '💬 Grup yine coşmuş'] },
  read: { at: ['sofa', 'stool'], label: 'okuyor', lines: ['📖 Tam heyecanlı yeri', '📰 Mama yine zamlanmış', '🤓 Temiz kod… yine'] },
  game: { at: ['sofa'], label: 'oyun oynuyor', lines: ['🎮 Bir el daha!', '😼 Rekor geliyor', '🕹️ Lag vardı, saymaz'] },
  bored: { at: ['stand'], label: 'sıkılıyor', lines: ['🥱 Sıkıldım…', '👀 İş yok mu?', '🎵 Mır mır mır', '🙄 Saat geçmiyor'] },
  nap: { at: ['bed'], label: 'uyukluyor', lines: ['💤 Zzz…', '😴 Beş dakika daha', '🐟 …balık…'] },
  scratch: { at: ['tree'], label: 'tırmalıyor', lines: ['🐾 Tırmala tırmala', '💪 Pençe günü'] },
};
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

const LONG_MS = 3 * 60_000; // bundan uzun süren işte kedi terler
const HARD_MS = 2 * 60_000; // bu kadar süren ya da 10+ araç kullanan iş kutlanır
const CHATS = [
  ['🤔 Merge çakışması gördün mü?', '🙈 Görmedim, görmek de istemem'],
  ['🚀 Cuma günü yayına alalım mı?', '😾 Asla.'],
  ['⌨️ Tab mı, boşluk mu?', '🐾 Pati.'],
  ['🤫 Müdür yine çalışıyor', '👂 Sesini kıs, duyar'],
  ['🧪 Testler geçti mi?', '😼 Bende geçiyor'],
  ['🐟 Mama saati kaçta?', '😋 Her saat mama saati'],
];

// Kendi masasında da oyalanabilir (müdür beklerken hep masasında).
const DESK_BREAKS = ['coffee', 'phone', 'read', 'game', 'bored', 'nap'];
const BOSS_BREAKS = ['coffee', 'phone', 'read', 'bored'];
const deskSpot = (a) => {
  const aisle = a.spot.z - SEAT - 0.75;
  return spot('desk', 0, [-2.8, LANE], [-2.8, aisle], [a.spot.x, aisle], [a.spot.x, a.spot.z - SEAT]);
};

function pathIn(spot, lead) {
  const seat = new THREE.Vector3(spot.x, 0, spot.z - SEAT);
  if (lead) {
    return [DOOR_IN.clone(), new THREE.Vector3(DOOR_X, 0, -0.7), new THREE.Vector3(-3.45, 0, -0.7), new THREE.Vector3(-3.45, 0, -4.9), new THREE.Vector3(spot.x, 0, -4.9), seat];
  }
  const aisle = spot.z - SEAT - 0.75;
  return [DOOR_IN.clone(), new THREE.Vector3(DOOR_X, 0, aisle), new THREE.Vector3(spot.x, 0, aisle), seat];
}

const themed = []; // { apply(dark) }

function buildRoom(scene) {
  const W = 16;
  const D = 12;
  // zemin
  const floorMat = new THREE.MeshStandardMaterial({ map: TEX.wood, roughness: 0.55 });
  themed.push({ apply: (dark) => floorMat.color.setHex(dark ? 0x9a8f88 : 0xffffff) });
  const floor = mesh(scene, G.plane, floorMat, [0, 0, 0], [W, D, 1], [-Math.PI / 2, 0, 0], { cast: false });
  floor.receiveShadow = true;
  const slab = std(0x5a4636, 0.9);
  box(scene, [W + 0.4, 0.45, D + 0.2], [-0.2, -0.226, -0.1], slab, null, { cast: false });
  const slabTop = std(0x3c2f25, 0.9);
  box(scene, [W + 0.42, 0.04, 0.06], [-0.2, -0.01, 6.0], slabTop, null, { cast: false });
  box(scene, [0.06, 0.04, D + 0.2], [8.0, -0.01, -0.1], slabTop, null, { cast: false });

  // duvarlar (ışık duvarlardan geçsin diye gölge atmaz)
  const wallMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  const capMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  themed.push({
    apply: (dark) => {
      wallMat.color.setHex(dark ? 0x3b3f52 : 0xefe8dc);
      capMat.color.setHex(dark ? 0x23252f : 0x9c8f7e);
    },
  });
  const H = 2.9;
  const wall = (size, pos) => {
    box(scene, size, pos, wallMat, null, { cast: false });
    box(scene, [size[0] + 0.01, 0.04, size[2] + 0.01], [pos[0], H + 0.02, pos[2]], capMat, null, { cast: false });
  };
  const doorL = DOOR_X - 0.58;
  const doorR = DOOR_X + 0.58;
  wall([doorL + 8.2, H, 0.22], [(-8.2 + doorL) / 2, H / 2, -6.11]);
  wall([8 - doorR, H, 0.22], [(doorR + 8) / 2, H / 2, -6.11]);
  box(scene, [doorR - doorL, H - 2.25, 0.22], [DOOR_X, 2.25 + (H - 2.25) / 2, -6.11], wallMat, null, { cast: false });
  box(scene, [doorR - doorL, 0.04, 0.23], [DOOR_X, H + 0.02, -6.11], capMat, null, { cast: false });
  wall([0.22, H, D + 0.2], [-8.11, H / 2, -0.1]);
  // süpürgelik
  const base = std(0x6b5440, 0.7);
  box(scene, [doorL + 8, 0.12, 0.03], [(-8 + doorL) / 2, 0.06, -5.99], base, null, { cast: false });
  box(scene, [8 - doorR, 0.12, 0.03], [(doorR + 8) / 2, 0.06, -5.99], base, null, { cast: false });
  box(scene, [0.03, 0.12, D], [-7.99, 0.06, 0], base, null, { cast: false });

  // kapı
  const frame = std(0x4d3a2a, 0.6);
  box(scene, [0.08, 2.28, 0.3], [doorL, 1.14, -6.08], frame);
  box(scene, [0.08, 2.28, 0.3], [doorR, 1.14, -6.08], frame);
  box(scene, [doorR - doorL + 0.08, 0.08, 0.3], [DOOR_X, 2.27, -6.08], frame);
  const door = new THREE.Group();
  door.position.set(doorL + 0.04, 0, -6.0);
  scene.add(door);
  box(door, [1.08, 2.2, 0.05], [0.54, 1.1, 0], std(0x8a6442, 0.55));
  for (const y of [0.6, 1.55]) box(door, [0.8, 0.6, 0.012], [0.54, y, 0.03], std(0x7a5636, 0.6));
  mesh(door, G.sphere, std(0xd8b25a, 0.25, 0.9), [0.95, 1.05, 0.06], 0.04);
  mesh(door, G.sphere, std(0xd8b25a, 0.25, 0.9), [0.95, 1.05, -0.06], 0.04);
  box(scene, [1.2, 0.02, 0.8], [DOOR_X, 0.011, -5.5], std(0x5a4a3a, 1), null, { cast: false });
  // çıkış ışığı
  box(scene, [0.4, 0.14, 0.05], [DOOR_X, 2.5, -5.98], std(0x1f8a4c, 0.5, 0, { emissive: 0x2fd070, emissiveIntensity: 1.4 }), null, { cast: false });

  // pencereler
  const glassMat = new THREE.MeshBasicMaterial({ map: TEX.skyDay, toneMapped: false });
  themed.push({ apply: (dark) => ((glassMat.map = dark ? TEX.skyNight : TEX.skyDay), (glassMat.needsUpdate = true)) });
  const sill = std(0xf4f1ea, 0.6);
  const winFrame = std(0x2b2e35, 0.4, 0.5);
  function windowAt(x, z, onLeft) {
    const g = new THREE.Group();
    g.position.set(x, 1.62, z);
    if (onLeft) g.rotation.y = Math.PI / 2;
    scene.add(g);
    const glass = new THREE.Mesh(G.plane, glassMat);
    glass.scale.set(1.9, 1.3, 1);
    glass.position.z = 0.005;
    g.add(glass);
    box(g, [2.02, 0.07, 0.07], [0, 0.68, 0.03], winFrame);
    box(g, [2.02, 0.07, 0.07], [0, -0.68, 0.03], winFrame);
    for (const sx of [-1, 0, 1]) box(g, [sx ? 0.07 : 0.04, 1.36, 0.07], [sx * 0.98, 0, 0.03], winFrame);
    box(g, [2.2, 0.05, 0.22], [0, -0.74, 0.1], sill);
  }
  windowAt(-5.5, -5.99, false);
  windowAt(-7.99, -3.6, true);
  windowAt(-7.99, 0.6, true);
  windowAt(-7.99, 3.9, true);

  // beyaz tahta, kanban, saat
  box(scene, [2.5, 1.3, 0.05], [-1.1, 1.55, -5.98], std(0xb9bcc2, 0.3, 0.7));
  const wb = new THREE.Mesh(G.plane, new THREE.MeshStandardMaterial({ map: TEX.whiteboard, roughness: 0.35 }));
  wb.scale.set(2.4, 1.2, 1);
  wb.position.set(-1.1, 1.55, -5.95);
  scene.add(wb);
  box(scene, [1.4, 0.04, 0.1], [-1.1, 0.88, -5.92], std(0xb9bcc2, 0.3, 0.7));
  ['#e0524c', '#378add', '#2fa866'].forEach((c, i) => box(scene, [0.14, 0.03, 0.03], [-1.5 + i * 0.2, 0.92, -5.9], std(new THREE.Color(c).getHex(), 0.5)));
  box(scene, [2.0, 1.36, 0.05], [2.1, 1.6, -5.98], std(0x6d4a2c, 0.7));
  const cork = new THREE.Mesh(G.plane, new THREE.MeshStandardMaterial({ map: TEX.cork, roughness: 0.95 }));
  cork.scale.set(1.88, 1.24, 1);
  cork.position.set(2.1, 1.6, -5.95);
  scene.add(cork);
  wb.userData.board = 'todos';
  cork.userData.board = 'tasks';
  const clock = new THREE.Group();
  clock.position.set(4.0, 2.25, -5.96);
  scene.add(clock);
  mesh(clock, G.cyl, std(0x2b2e35, 0.4, 0.5), [0, 0, 0], [0.26, 0.05, 0.26], [Math.PI / 2, 0, 0]);
  mesh(clock, G.cyl, std(0xfafaf5, 0.6), [0, 0, 0.027], [0.23, 0.01, 0.23], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    box(clock, [0.015, i % 3 ? 0.03 : 0.05, 0.01], [Math.sin(a) * 0.19, Math.cos(a) * 0.19, 0.035], std(0x222222, 0.5), [0, 0, -a], { cast: false });
  }
  const hand = (len, wdt) => {
    const p = new THREE.Group();
    p.position.z = 0.04;
    clock.add(p);
    box(p, [wdt, len, 0.008], [0, len / 2 - 0.02, 0], std(0x222222, 0.5), null, { cast: false });
    return p;
  };
  const hourHand = hand(0.12, 0.022);
  const minHand = hand(0.18, 0.014);

  // sunucu dolabı
  const rack = new THREE.Group();
  rack.position.set(4.9, 0, -5.55);
  scene.add(rack);
  box(rack, [0.7, 1.9, 0.7], [0, 0.95, 0], std(0x1d1f24, 0.4, 0.5));
  box(rack, [0.6, 1.75, 0.02], [0, 0.97, 0.351], std(0x2a2d34, 0.2, 0.3, { transparent: true, opacity: 0.85 }));
  const leds = [];
  for (let i = 0; i < 9; i++) {
    box(rack, [0.52, 0.12, 0.02], [0, 0.25 + i * 0.18, 0.34], std(0x30343c, 0.5, 0.4), null, { cast: false });
    for (let k = 0; k < 3; k++) {
      const m = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, emissive: k === 2 ? 0x3aa0ff : 0x3fe0a0, emissiveIntensity: 1.5 });
      leds.push(box(rack, [0.025, 0.025, 0.01], [0.15 + k * 0.05, 0.25 + i * 0.18, 0.365], m, null, { cast: false }));
    }
  }

  const rackSign = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ map: TEX.rackSign, toneMapped: false }));
  rackSign.scale.set(0.58, 0.36, 1);
  rackSign.position.set(0, 1.5, 0.38);
  rack.add(rackSign);
  rack.traverse((o) => (o.userData.board = 'git'));

  // lead odası: halı, cam bölme, kitaplık, sehpa
  const rugLead = new THREE.Mesh(G.plane, new THREE.MeshStandardMaterial({ map: TEX.leadRug, roughness: 1 }));
  rugLead.rotation.x = -Math.PI / 2;
  rugLead.position.set(-5.5, 0.012, -3.7);
  rugLead.scale.set(3.6, 2.7, 1);
  rugLead.receiveShadow = true;
  scene.add(rugLead);
  const glass = new THREE.MeshStandardMaterial({ color: 0xbcd8ee, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false });
  const alu = std(0xaeb4bd, 0.3, 0.8);
  const pane = (x1, z1, x2, z2) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const rotY = Math.atan2(x2 - x1, z2 - z1) + Math.PI / 2;
    box(scene, [len, 2.2, 0.03], [cx, 1.1, cz], glass, [0, rotY, 0], { cast: false, receive: false });
    box(scene, [len, 0.06, 0.07], [cx, 2.22, cz], alu, [0, rotY, 0]);
    box(scene, [len, 0.05, 0.07], [cx, 0.025, cz], alu, [0, rotY, 0]);
    // buzlu şerit
    box(scene, [len, 0.08, 0.035], [cx, 1.1, cz], std(0xffffff, 0.9, 0, { transparent: true, opacity: 0.45 }), [0, rotY, 0], { cast: false });
  };
  pane(-8, -1.6, -3.95, -1.6);
  pane(-3.0, -1.6, -3.0, -6.0);
  for (const [x, z] of [[-3.95, -1.6], [-3.0, -1.6], [-3.0, -6.0]]) box(scene, [0.07, 2.25, 0.07], [x, 1.12, z], alu);
  // kitaplık
  const shelf = new THREE.Group();
  shelf.position.set(-7.55, 0, -5.55);
  scene.add(shelf);
  box(shelf, [0.85, 2.1, 0.4], [0, 1.05, 0], std(0x6b4a30, 0.6));
  const r = rng(21);
  for (let row = 0; row < 4; row++) {
    box(shelf, [0.78, 0.03, 0.36], [0, 0.25 + row * 0.5, 0.03], std(0x8a623f, 0.6));
    let bx = -0.36;
    while (bx < 0.32) {
      const bw = 0.04 + r() * 0.05;
      const bh = 0.25 + r() * 0.15;
      box(shelf, [bw, bh, 0.26], [bx + bw / 2, 0.27 + row * 0.5 + bh / 2, 0.04], std(new THREE.Color().setHSL(r(), 0.45, 0.45).getHex(), 0.8), r() > 0.85 ? [0, 0, 0.15] : null);
      bx += bw + 0.008;
    }
  }
  plant(scene, [-7.4, -2.1], 1.1, 4);

  // mutfak köşesi
  const counter = new THREE.Group();
  counter.position.set(-7.6, 0, 3.6);
  scene.add(counter);
  box(counter, [0.65, 0.86, 2.6], [0, 0.43, 0], std(0x3f6b70, 0.6));
  box(counter, [0.72, 0.05, 2.7], [0, 0.885, 0], std(0xe9e6df, 0.35));
  for (let i = 0; i < 4; i++) box(counter, [0.012, 0.72, 0.6], [0.33, 0.42, -0.96 + i * 0.64], std(0x2f5257, 0.6));
  box(counter, [0.36, 0.45, 0.32], [-0.05, 1.13, -0.7], std(0x26282d, 0.35, 0.6));
  box(counter, [0.02, 0.08, 0.14], [0.13, 1.2, -0.7], std(0xff8a3a, 0.4, 0, { emissive: 0xff7a20, emissiveIntensity: 1.2 }), null, { cast: false });
  ['#d4537e', '#378add', '#f4f1ea'].forEach((c, i) => mesh(counter, G.cyl, std(new THREE.Color(c).getHex(), 0.4), [0, 0.96, 0.1 + i * 0.16], [0.045, 0.1, 0.045]));
  mesh(counter, G.sphere, std(0xc04a3a, 0.5), [-0.05, 0.98, 0.85], [0.18, 0.06, 0.18]);
  for (const [dx, c] of [[-0.05, 0xf2b236], [0.05, 0xd94a30], [0, 0x8ac24a]]) mesh(counter, G.sphere, std(c, 0.5), [dx, 1.04, 0.85 + dx], 0.05);
  box(scene, [0.7, 1.85, 0.75], [-7.6, 0.925, 5.45], std(0xe4e6ea, 0.3, 0.3));
  box(scene, [0.02, 0.5, 0.04], [-7.24, 1.25, 5.2], std(0x9aa0a8, 0.3, 0.8));

  // toplantı masası
  const meet = new THREE.Group();
  meet.position.set(-3.6, 0, 4.2);
  scene.add(meet);
  mesh(meet, G.cyl, WOOD(), [0, 0.74, 0], [0.75, 0.05, 0.75]);
  mesh(meet, G.cyl, METAL(), [0, 0.37, 0], [0.05, 0.72, 0.05]);
  mesh(meet, G.cyl, METAL(), [0, 0.02, 0], [0.35, 0.03, 0.35]);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const st = new THREE.Group();
    st.position.set(Math.sin(a) * 1.1, 0, Math.cos(a) * 1.1);
    meet.add(st);
    mesh(st, G.cyl, std([0xd4537e, 0x378add, 0xe8a13a][i], 0.8), [0, 0.48, 0], [0.2, 0.06, 0.2]);
    mesh(st, G.cyl, METAL(), [0, 0.24, 0], [0.025, 0.46, 0.025]);
    mesh(st, G.cyl, METAL(), [0, 0.02, 0], [0.16, 0.02, 0.16]);
  }
  box(meet, [0.3, 0.01, 0.22], [0.15, 0.77, 0.1], std(0xffffff, 0.9), [0, 0.4, 0]);

  // dinlenme köşesi: halı, kanepe, sehpa, lamba, kedi ağacı
  const rug = new THREE.Mesh(G.disc, new THREE.MeshStandardMaterial({ map: TEX.rug, roughness: 1 }));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(4.7, 0.012, 4.5);
  rug.scale.setScalar(1.7);
  rug.receiveShadow = true;
  scene.add(rug);
  const sofa = new THREE.Group();
  sofa.position.set(4.7, 0, 3.6);
  sofa.rotation.y = Math.PI;
  scene.add(sofa);
  const sofaMat = std(0x4e6f9e, 0.95);
  box(sofa, [2.6, 0.32, 0.85], [0, 0.26, 0], sofaMat);
  box(sofa, [2.6, 0.55, 0.22], [0, 0.6, 0.32], sofaMat);
  for (const sx of [-1, 1]) box(sofa, [0.22, 0.48, 0.85], [sx * 1.3, 0.38, 0], sofaMat);
  for (const sx of [-0.62, 0.62]) box(sofa, [1.18, 0.12, 0.62], [sx, 0.47, -0.08], std(0x5b7cad, 0.95));
  box(sofa, [0.32, 0.3, 0.12], [-0.85, 0.66, 0.12], std(0xe8a13a, 0.95), [-0.2, 0.2, 0]);
  for (const sx of [-1, 1]) box(sofa, [0.06, 0.1, 0.06], [sx * 1.25, 0.05, -0.35], METAL());
  const table = new THREE.Group();
  table.position.set(4.7, 0, 5.1);
  scene.add(table);
  box(table, [1.2, 0.05, 0.6], [0, 0.4, 0], WOOD());
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(table, [0.04, 0.38, 0.04], [sx * 0.54, 0.19, sz * 0.25], METAL());
  for (let i = 0; i < 3; i++) box(table, [0.26, 0.02, 0.34], [-0.3, 0.435 + i * 0.022, 0], std([0xd4537e, 0x378add, 0xf4f1ea][i], 0.7), [0, 0.2 * i, 0]);
  mesh(table, G.cyl, std(0xf4f1ea, 0.4), [0.3, 0.47, 0.05], [0.05, 0.09, 0.05]);
  // televizyon ve konsol: kanepenin karşısında, ekranı kanepeye dönük
  const tv = new THREE.Group();
  tv.position.set(4.7, 0, 5.74);
  scene.add(tv);
  box(tv, [1.9, 0.3, 0.38], [0, 0.17, 0], std(0x4d3a2a, 0.6));
  for (const sx of [-0.62, 0.62]) box(tv, [0.58, 0.2, 0.012], [sx, 0.17, -0.2], std(0x6b4a30, 0.6));
  box(tv, [0.3, 0.07, 0.22], [0, 0.355, -0.04], std(0xf4f5f7, 0.35, 0.2));
  box(tv, [0.22, 0.012, 0.004], [0, 0.355, -0.153], std(0x3aa0ff, 0.4, 0, { emissive: 0x3aa0ff, emissiveIntensity: 1.4 }), null, { cast: false });
  box(tv, [0.08, 0.16, 0.08], [0, 0.46, 0.08], METAL());
  box(tv, [1.5, 0.88, 0.07], [0, 0.98, 0.08], std(0x16171c, 0.35, 0.5));
  const screen = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ map: TEX.tv, toneMapped: false }));
  screen.scale.set(1.42, 0.8, 1);
  screen.position.set(0, 0.98, 0.04);
  screen.rotation.y = Math.PI;
  tv.add(screen);

  // yumak ve kedi yatağı
  mesh(scene, G.sphere, std(0xd4537e, 0.95), [3.0, 0.1, 5.4], 0.1);
  const bed = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.1, 10, 24), std(0x8a6fb0, 0.95));
  bed.rotation.x = -Math.PI / 2;
  bed.position.set(6.8, 0.1, 3.1);
  bed.castShadow = bed.receiveShadow = true;
  scene.add(bed);
  mesh(scene, G.cyl, std(0xb7a3d6, 0.95), [6.8, 0.05, 3.1], [0.3, 0.06, 0.3]);
  // kedi ağacı
  const tree = new THREE.Group();
  tree.position.set(7.3, 0, 5.2);
  scene.add(tree);
  const sisal = std(0xc7a878, 1);
  const plush = std(0x9c8a78, 1);
  box(tree, [0.8, 0.08, 0.8], [0, 0.04, 0], plush);
  mesh(tree, G.cyl, sisal, [0, 0.8, 0], [0.09, 1.5, 0.09]);
  mesh(tree, G.cyl, sisal, [0.22, 0.5, -0.2], [0.07, 0.9, 0.07]);
  box(tree, [0.6, 0.06, 0.5], [0.05, 0.95, 0], plush);
  box(tree, [0.5, 0.06, 0.5], [0, 1.6, 0], plush);
  mesh(tree, G.sphere, std(0xf2b236, 0.6), [0.2, 0.82, 0.22], 0.04);
  box(tree, [0.005, 0.12, 0.005], [0.2, 0.89, 0.22], std(0xffffff, 0.8));

  // bitkiler
  plant(scene, [-7.3, -0.8], 1.0, 7);
  plant(scene, [7.3, -5.4], 1.25, 9);
  plant(scene, [2.9, 5.55], 0.9, 12);
  plant(scene, [-2.3, -5.55], 0.85, 15);
  plant(scene, [7.35, 0.2], 1.05, 18);

  // lambalar
  const lampShadeMats = [];
  function floorLamp(x, z) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    scene.add(g);
    mesh(g, G.cyl, METAL(), [0, 0.02, 0], [0.18, 0.03, 0.18]);
    mesh(g, G.cyl, METAL(), [0, 0.8, 0], [0.018, 1.6, 0.018]);
    const shade = new THREE.MeshStandardMaterial({ color: 0xf4e6c8, roughness: 0.8, emissive: 0xffc070, emissiveIntensity: 0.2, side: THREE.DoubleSide });
    lampShadeMats.push(shade);
    mesh(g, new THREE.CylinderGeometry(0.16, 0.26, 0.3, 24, 1, true), shade, [0, 1.68, 0]);
  }
  floorLamp(6.4, 5.6);
  floorLamp(-4.0, -5.5);
  themed.push({
    apply: (dark) => lampShadeMats.forEach((m) => (m.emissiveIntensity = dark ? 1.6 : 0.25)),
  });

  const backWall = scene.children.filter((o) => o.position.z <= -5.89);
  const leftWall = scene.children.filter((o) => o.position.x <= -7.95 && !backWall.includes(o));
  return { door, leds, hourHand, minHand, boardMeshes: [wb, cork, rack], backWall, leftWall };
}

function buildLeadDesk(scene) {
  const d = deskUnit(scene, LEAD_DESK, { wide: 2.1, chair: CATS.lead.chair, big: true, top: std(0x6b4630, 0.45) });
  const g = d.group;
  // ikinci monitör, isim plakası, kupa, masa lambası
  const mon2 = new THREE.Group();
  mon2.position.set(-0.05, 0.765, 0.2);
  mon2.rotation.y = Math.atan2(-0.05, 0.9);
  g.add(mon2);
  box(mon2, [0.18, 0.015, 0.12], [0, 0, 0], METAL());
  box(mon2, [0.04, 0.28, 0.03], [0, 0.14, 0.03], METAL());
  box(mon2, [0.6, 0.36, 0.035], [0, 0.4, 0], std(0x1c1d21, 0.4, 0.3));
  box(mon2, [0.56, 0.32, 0.005], [0, 0.4, -0.02], std(0x101318, 0.3, 0, { emissive: 0x24305a, emissiveIntensity: 1.2 }), null, { cast: false });
  const plate = new THREE.Mesh(
    G.plane,
    new THREE.MeshStandardMaterial({
      map: canvasTex(256, 64, (c) => {
        c.fillStyle = '#d9b343';
        c.fillRect(0, 0, 256, 64);
        c.fillStyle = '#2a2140';
        c.font = `800 38px ${FONT}`;
        c.textAlign = 'center';
        c.fillText('LEAD', 128, 46);
      }),
      roughness: 0.3,
      metalness: 0.6,
    }),
  );
  plate.scale.set(0.32, 0.08, 1);
  plate.position.set(0.1, 0.81, 0.385);
  plate.rotation.x = -0.25;
  g.add(plate);
  box(g, [0.34, 0.07, 0.05], [0.1, 0.79, 0.36], std(0x3a2a1c, 0.6), [-0.25, 0, 0]);
  const gold = std(0xe7c14a, 0.25, 0.85);
  mesh(g, G.cyl, gold, [-0.82, 0.8, 0.25], [0.06, 0.04, 0.06]);
  mesh(g, G.cyl, gold, [-0.82, 0.88, 0.25], [0.015, 0.12, 0.015]);
  mesh(g, new THREE.CylinderGeometry(0.08, 0.03, 0.12, 20), gold, [-0.82, 1.0, 0.25]);
  mesh(g, G.cyl, std(0x7a6ff0, 0.5), [0.85, 0.82, -0.2], [0.05, 0.1, 0.05]);
  const lamp = new THREE.Group();
  lamp.position.set(0.85, 0.765, 0.25);
  g.add(lamp);
  mesh(lamp, G.cyl, METAL(), [0, 0.01, 0], [0.09, 0.02, 0.09]);
  box(lamp, [0.02, 0.4, 0.02], [0, 0.2, 0], METAL(), [0.3, 0, 0]);
  mesh(lamp, G.cone, std(0x2b2e35, 0.4, 0.5), [0, 0.42, -0.1], [0.09, 0.12, 0.09], [Math.PI + 0.6, 0, 0]);
  // alçak dolap
  box(scene, [0.5, 0.6, 1.6], [-7.7, 0.3, -3.6], std(0x6b4630, 0.55));
  plant(scene, [-7.7, -3.1], 0.55, 31).position.y = 0.6;
  box(scene, [0.3, 0.2, 0.25], [-7.7, 0.7, -4.0], std(0xd9b343, 0.3, 0.7));
  return d;
}

/* ---------------------------------------------------------------- ana akış */

function main() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xe6eeff, 0x6b5a48, 1.2);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.4);
  sun.position.set(-9, 14, -5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 40 });
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xdfe6ff, 0.5);
  fill.position.set(10, 8, 12);
  scene.add(fill);
  const points = [
    [0xffc27a, -5.5, 1.9, -3.2],
    [0xffc27a, 6.4, 1.8, 5.4],
    [0xffd9a8, 1.5, 2.8, -0.3],
    [0xffd9a8, -4, 2.6, 4],
    [0xffe0b0, -7.2, 1.6, 3.6],
  ].map(([c, x, y, z]) => {
    const p = new THREE.PointLight(c, 0, 9, 1.6);
    p.position.set(x, y, z);
    scene.add(p);
    return p;
  });
  const room = buildRoom(scene);
  const leadDesk = buildLeadDesk(scene);
  const desks = SLOTS.map((slot) => deskUnit(scene, slot));

  function applyTheme() {
    const dark = themeName() === 'dark';
    themed.forEach((t) => t.apply(dark));
    hemi.intensity = dark ? 0.85 : 1.25;
    hemi.color.setHex(dark ? 0x7a88c8 : 0xe6eeff);
    sun.intensity = dark ? 0.9 : 2.4;
    sun.color.setHex(dark ? 0x8ea4ff : 0xfff0dc);
    fill.intensity = dark ? 0.5 : 0.5;
    points.forEach((p, i) => (p.intensity = dark ? [9, 10, 7, 6, 5][i] : [1.5, 1.5, 0, 0, 0][i]));
    renderer.toneMappingExposure = dark ? 1.3 : 1.0;
  }
  applyTheme();
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  /* --- kamera: sürükle döndür, sağ tık/shift sürükle kaydır, tekerlek yakınlaştır */
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const HOME = { az: 0.74, el: 0.68, zoom: 1, tx: 0.2, ty: 0.6, tz: 0.2, near: 0.1 };
  const view = { ...HOME };
  const goal = { ...HOME };
  const target = new THREE.Vector3();
  let viewH = 14;
  function frame() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    viewH = Math.max(13.2, 20.5 / (w / h)) / view.zoom;
    Object.assign(camera, { left: (-viewH * w) / h / 2, right: (viewH * w) / h / 2, top: viewH / 2, bottom: -viewH / 2 });
    target.set(view.tx, view.ty, view.tz);
    camera.near = view.near;
    const d = 40;
    camera.position.set(target.x + Math.sin(view.az) * Math.cos(view.el) * d, target.y + Math.sin(view.el) * d, target.z + Math.cos(view.az) * Math.cos(view.el) * d);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(frame).observe(host);

  const canvas = renderer.domElement;
  let drag = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan: e.button !== 0 || e.shiftKey };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return hover(e);
    // Yüz yüze görünümde sürüklemek önce ofise döndürür.
    if (selected) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
      select(null);
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.pan) {
      const unit = viewH / host.clientHeight;
      const right = new THREE.Vector3(Math.cos(view.az), 0, -Math.sin(view.az));
      const fwd = new THREE.Vector3(-Math.sin(view.az), 0, -Math.cos(view.az));
      const move = right.multiplyScalar(-dx * unit).add(fwd.multiplyScalar((dy * unit) / Math.sin(view.el)));
      goal.tx = THREE.MathUtils.clamp(goal.tx + move.x, -7, 7);
      goal.tz = THREE.MathUtils.clamp(goal.tz + move.z, -5.5, 5.5);
    } else {
      goal.az -= dx * 0.006;
      goal.el = THREE.MathUtils.clamp(goal.el + dy * 0.004, 0.38, 1.2);
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    canvas.classList.remove('dragging');
    if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) {
      const cat = pick(e);
      const board = cat ? null : pickBoard(e);
      if (board) window.dispatchEvent(new CustomEvent('office:board', { detail: board }));
      else select(cat);
    }
    drag = null;
  });
  // En kısa yoldan dönsün diye açı, bulunulan tura göre ayarlanır.
  const near = (az) => view.az + Math.atan2(Math.sin(az - view.az), Math.cos(az - view.az));
  function goHome() {
    select(null);
    Object.assign(goal, HOME, { az: near(HOME.az) });
  }
  canvas.addEventListener('dblclick', goHome);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selected && !document.querySelector('dialog[open]')) select(null);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (selected) select(null);
    goal.zoom = THREE.MathUtils.clamp(goal.zoom * Math.exp(-e.deltaY * 0.0012), 0.7, 3.2);
  }, { passive: false });
  window.addEventListener('office:view', (e) => {
    const cmd = e.detail;
    if (selected) select(null);
    if (cmd === 'in') goal.zoom = Math.min(3.2, goal.zoom * 1.25);
    if (cmd === 'out') goal.zoom = Math.max(0.7, goal.zoom / 1.25);
    if (cmd === 'home') goHome();
  });

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const roots = [...actors.values()].map((a) => a.cat.root);
    const hit = raycaster.intersectObjects(roots, true).find((h) => h.object.visible);
    if (!hit) return null;
    for (const [id, a] of actors) if (a.cat.root === hit.object.userData.catRoot) return id;
    return null;
  }
  // pick() ışını kurduktan sonra çağrılır.
  function pickBoard(e) {
    pick(e);
    const hit = raycaster.intersectObjects(room.boardMeshes, true).find((h) => h.object.visible);
    return hit?.object.userData.board ?? null;
  }
  let hoverAt = 0;
  function hover(e) {
    const now = performance.now();
    if (now - hoverAt < 60) return;
    hoverAt = now;
    const board = pickBoard(e);
    canvas.classList.toggle('pointing', !!(pick(e) || board));
    canvas.title = { todos: 'Yapılacaklar listesi', tasks: 'Görev panosu', git: 'Git durumu' }[board] ?? '';
    canvas.title = tx(canvas.title);
  }

  /* --- oyuncular */
  const actors = new Map();
  let beforeFace = null;
  let faceSince = 0;
  let wasAllDone;
  let tvOn = false;
  let tvAt = 0;
  const gone = new Set();
  let project;
  let seen;
  let selected = null;
  let firstSync = true;

  function select(id) {
    const next = id && actors.has(id) ? id : null;
    if (next && !selected) beforeFace = { ...goal };
    if (!next && selected && beforeFace) {
      Object.assign(goal, beforeFace, { az: near(beforeFace.az) });
      beforeFace = null;
    }
    if (next !== selected) {
      faceSince = performance.now() / 1000;
      if (next) meow();
    }
    selected = next;
    tagLayer.classList.toggle('face', !!selected);
    cardKey = '';
    window.dispatchEvent(new CustomEvent('office:selected', { detail: selected }));
  }
  window.addEventListener('office:select', (e) => select(e.detail));

  function deskFor(data) {
    if (data.kind === 'lead') return { desk: leadDesk, spot: LEAD_DESK, lead: true };
    // Rol başına sabit tercih: aynı tip ajan hep aynı masaya otursun (yoksa ilk boş masa).
    const prefer = { backend: 0, frontend: 1, test: 2, codex: 3, agy: 4 }[data.role];
    let i = prefer !== undefined && !desks[prefer].taken ? prefer : desks.findIndex((d) => !d.taken);
    if (i < 0) return null;
    return { desk: desks[i], spot: SLOTS[i], lead: false };
  }

  function add(data, walk) {
    let place = deskFor(data);
    if (!place) {
      const idler = [...actors.values()].find((x) => !x.lead && x.lounge?.spot.type === 'desk');
      const next = idler && chooseBreak(idler);
      if (next) {
        walkToBreak(idler, next, idler.lounge.spot.via.slice(0, -1).reverse());
        freeDesk(idler);
        place = deskFor(data);
      }
    }
    if (!place) return; // masa kalmadı: sağdaki listede görünür
    place.desk.taken = true;
    const cat = makeCat(data.role);
    scene.add(cat.root);
    const seat = new THREE.Vector3(place.spot.x, 0, place.spot.z - SEAT);
    const path = walk ? pathIn(place.spot, place.lead) : [];
    cat.root.position.copy(walk ? DOOR_OUT : seat);
    cat.root.rotation.y = walk ? Math.PI : 0;
    if (!place.lead) {
      place.desk.props = deskProps(data.role);
      place.desk.group.add(place.desk.props);
      place.desk.logo.material.color.set(ROLE_COLOR[data.role] ?? ROLE_COLOR.other);
    }
    const tag = document.createElement('button');
    tag.type = 'button';
    tag.className = 'tag';
    tag.dataset.role = data.role;
    const dot = document.createElement('i');
    const label = document.createElement('b');
    const st = document.createElement('small');
    const say = document.createElement('span');
    say.className = 'say';
    say.hidden = true;
    tag.append(dot, label, st, say);
    tag.addEventListener('click', () => select(data.id));
    tagLayer.append(tag);
    actors.set(data.id, {
      data, cat, tag, desk: place.desk, spot: place.spot, lead: place.lead, seat,
      path, leaving: false, lounge: null, prop: null, say, sayAt: 0, sit: walk ? 0 : 1, doneAt: 0, phase: Math.random() * 10, blinkAt: 2 + Math.random() * 3,
    });
  }

  function freeDesk(a) {
    if (!a.desk) return;
    a.desk.taken = false;
    if (a.desk.props) {
      a.desk.group.remove(a.desk.props);
      a.desk.props = null;
    }
    a.desk.logo.material.color.set(0x333333);
    a.desk.screen.mode = 'off';
    drawScreen(a.desk.screen, 'off', '#000', 0);
    a.desk = null;
  }

  // Elde tutulan eşya: fincan patide, diğerleri iki patinin önünde.
  function setProp(a, kind) {
    a.prop?.removeFromParent();
    a.prop = null;
    if (!['coffee', 'phone', 'read', 'game'].includes(kind)) return;
    const g = new THREE.Group();
    if (kind === 'coffee') {
      g.position.set(0, -0.25, 0.09);
      mesh(g, G.cyl, std(0xf4f1ea, 0.4), [0, 0, 0], [0.055, 0.1, 0.055]);
      mesh(g, G.cyl, std(0x4a2c1a, 0.6), [0, 0.052, 0], [0.045, 0.008, 0.045]);
      a.cat.arms[1].add(g);
    } else {
      g.position.set(0, 0.65, 0.31);
      if (kind === 'phone') {
        box(g, [0.11, 0.19, 0.022], [0, 0, 0], std(0x1b1c21, 0.3, 0.4), [-0.35, 0, 0]);
        box(g, [0.09, 0.16, 0.004], [0, 0.003, -0.015], std(0x8fd0ff, 0.4, 0, { emissive: 0x4aa8ff, emissiveIntensity: 0.9 }), [-0.35, 0, 0], { cast: false });
      } else if (kind === 'read') {
        const cover = std(pickOne([0xd4537e, 0x2f8f6b, 0xe8a13a, 0x5566cc]), 0.8);
        for (const sx of [-1, 1]) {
          box(g, [0.19, 0.25, 0.018], [sx * 0.092, 0.03, 0], cover, [-0.35, sx * -0.35, 0]);
          box(g, [0.17, 0.23, 0.006], [sx * 0.088, 0.03, -0.014], std(0xfaf7ee, 0.9), [-0.35, sx * -0.35, 0], { cast: false });
        }
      } else {
        box(g, [0.24, 0.1, 0.06], [0, -0.01, 0], std(0x2b2e35, 0.35, 0.4));
        for (const sx of [-1, 1]) mesh(g, G.sphere, std(0x2b2e35, 0.35, 0.4), [sx * 0.12, -0.035, 0], 0.05);
        mesh(g, G.sphere, std(0xe0524c, 0.4), [0.06, 0.045, 0], 0.016);
        mesh(g, G.sphere, std(0x3aa0ff, 0.4), [-0.06, 0.045, 0], 0.016);
      }
      a.cat.body.add(g);
    }
    a.prop = g;
  }

  // Boş yeri olan bir aktivite seç; başkasının yapmadığı öncelikli.
  function chooseBreak(a, instant) {
    const others = [...actors.values()].filter((x) => x !== a && x.lounge);
    const taken = new Set(others.map((x) => x.lounge.spot));
    const doing = new Set(others.map((x) => x.lounge.act));
    const free = (act) => SPOTS.filter((s) => BREAKS[act].at.includes(s.type) && !taken.has(s));
    let acts = Object.keys(BREAKS).filter((act) => act !== a.lounge?.act && free(act).length);
    if (instant) acts = acts.filter((act) => act !== 'coffee' || Math.random() < 0.5);
    const fresh = acts.filter((act) => !doing.has(act));
    if (!acts.length) return null;
    // Koltukta ya da masada biri varsa çoğu zaman yanına gider.
    const company = others.map((x) => x.lounge.spot.type).filter((type) => type === 'sofa' || type === 'stool');
    const near = company.length && Math.random() < 0.6 ? pickOne(company) : null;
    const joinable = near ? acts.filter((act) => free(act).some((s) => s.type === near)) : [];
    const act = pickOne(joinable.length ? joinable : fresh.length ? fresh : acts);
    const spots = free(act);
    return { act, spot: pickOne(joinable.length ? spots.filter((s) => s.type === near) : spots) };
  }

  function deskBreak(a, t) {
    const act = pickOne((a.lead ? BOSS_BREAKS : DESK_BREAKS).filter((x) => x !== a.lounge?.act));
    a.lounge = { act, spot: a.lounge?.spot ?? deskSpot(a), phase: 'do', until: t ? t + 20 + Math.random() * 25 : 0 };
    setProp(a, act);
  }

  function relax(a, instant) {
    // Bazen masasından hiç kalkmaz.
    if (Math.random() < 0.4) {
      if (instant) {
        a.sit = 1;
        a.cat.root.position.copy(a.seat);
        a.cat.root.rotation.y = 0;
      }
      deskBreak(a);
      return;
    }
    let next = chooseBreak(a, instant);
    if (!next) {
      // Boş yer yok: en eski dinlenen ofisten çıkar.
      const oldest = [...actors.values()].find((x) => x.lounge && x.lounge.spot.type !== 'desk' && !x.leaving);
      if (!oldest) return;
      next = { act: oldest.lounge.act, spot: oldest.lounge.spot };
      const p = oldest.cat.root.position;
      oldest.lounge = null;
      setProp(oldest, null);
      oldest.leaving = true;
      oldest.path = [v3(p.x, LANE), v3(DOOR_X, LANE), DOOR_IN.clone(), DOOR_OUT.clone()];
    }
    const aisle = a.spot.z - SEAT - 0.75;
    freeDesk(a);
    if (instant) {
      a.lounge = { ...next, phase: 'do', until: 0 };
      a.path = [];
      a.sit = next.spot.sit ? 1 : 0;
      a.cat.root.position.copy(next.spot.via.at(-1));
      a.cat.root.rotation.y = next.spot.yaw;
      setProp(a, next.act);
      return;
    }
    walkToBreak(a, next, [v3(a.spot.x, aisle), v3(-2.8, aisle), v3(-2.8, LANE)]);
  }

  // Kahve içecekse önce makineye uğrar.
  function walkToBreak(a, next, lead) {
    const coffee = next.act === 'coffee';
    setProp(a, null);
    a.lounge = { ...next, phase: coffee ? 'toCoffee' : 'go', until: 0 };
    a.path = [...lead, ...(coffee ? COFFEE : next.spot).via].map((v) => v.clone());
  }

  function stepBreak(a, t) {
    const l = a.lounge;
    if (l.phase === 'toCoffee') Object.assign(l, { phase: 'brew', until: t + 2.5 });
    else if (l.phase === 'brew' && t > l.until) {
      setProp(a, 'coffee');
      l.phase = 'go';
      a.path = [v3(COFFEE.via.at(-1).x, LANE), ...l.spot.via].map((v) => v.clone());
    } else if (l.phase === 'go') {
      setProp(a, l.act);
      Object.assign(l, { phase: 'do', until: 0 });
    } else if (l.phase === 'do') {
      l.until ||= t + 25 + Math.random() * 30;
      if (t < l.until) return;
      const atDesk = l.spot.type === 'desk';
      if (atDesk && (a.lead || Math.random() < 0.5)) return deskBreak(a, t);
      const next = chooseBreak(a);
      if (!next) l.until = 0;
      else {
        walkToBreak(a, next, l.spot.via.slice(0, -1).reverse());
        if (atDesk) freeDesk(a);
      }
    }
  }

  // Aynı ajan yeniden iş alırsa boş bir masaya döner.
  function backToWork(a) {
    // Zaten masasındaysa eşyayı bırakıp işe döner.
    if (a.lounge.spot.type === 'desk') {
      a.lounge = null;
      a.doneAt = 0;
      setProp(a, null);
      return;
    }
    const place = deskFor(a.data);
    if (!place) return;
    const p = a.cat.root.position;
    const { spot: from, phase } = a.lounge;
    let out = [v3(p.x, LANE)];
    if (phase === 'do') out = from.via.slice(0, -1).reverse();
    else if (from.type === 'sofa' && p.x > 2.4 && p.z > 3.0) out = [v3(p.x, 4.4), v3(2.7, 4.4), v3(2.7, LANE)];
    const aisle = place.spot.z - SEAT - 0.75;
    const seat = v3(place.spot.x, place.spot.z - SEAT);
    Object.assign(a, { desk: place.desk, spot: place.spot, seat, lounge: null, doneAt: 0 });
    a.path = [...out.map((v) => v.clone()), v3(-2.8, LANE), v3(-2.8, aisle), v3(place.spot.x, aisle), seat];
    place.desk.taken = true;
    place.desk.props = deskProps(a.data.role);
    place.desk.group.add(place.desk.props);
    place.desk.logo.material.color.set(ROLE_COLOR[a.data.role] ?? ROLE_COLOR.other);
    setProp(a, null);
  }

  function remove(id) {
    const a = actors.get(id);
    if (!a) return;
    scene.remove(a.cat.root);
    a.tag.remove();
    freeDesk(a);
    actors.delete(id);
    if (selected === id) select(null);
  }

  let boardKey = '';
  function paintBoards(boards) {
    const key = JSON.stringify([english(), boards ?? null]);
    if (key === boardKey) return;
    boardKey = key;
    const paint = (tex, draw, data) => {
      const c = tex.image;
      draw(c.getContext('2d'), c.width, c.height, data);
      tex.needsUpdate = true;
    };
    paint(TEX.whiteboard, drawWhiteboard, boards?.todos ?? []);
    paint(TEX.cork, drawCork, boards?.tasks ?? []);
    paint(TEX.rackSign, drawRackSign, boards?.git ?? null);
  }

  function sync(next) {
    paintBoards(next.boards);
    labelSound();
    const switched = next.project !== project;
    const todos = next.boards?.todos ?? [];
    const allDone = todos.length >= 3 && todos.every((x) => x.status === 'completed');
    if (allDone && wasAllDone === false && !switched && !firstSync) celebrate();
    wasAllDone = allDone;
    if (switched) {
      for (const id of [...actors.keys()]) remove(id);
      gone.clear();
      project = next.project;
    }
    const wanted = new Set();
    for (const data of next.actors) {
      if (gone.has(data.id) && data.status === 'completed') continue;
      wanted.add(data.id);
      let a = actors.get(data.id);
      if (a?.leaving && a.lead) {
        remove(data.id);
        a = undefined;
      }
      if (!a) {
        add(data, !(switched || firstSync));
        // Sayfa açıldığında çoktan bitmiş olan doğrudan mola köşesinde görünür.
        const fresh = actors.get(data.id);
        if (fresh && data.status === 'completed' && (switched || firstSync)) relax(fresh, true);
        continue;
      }
      const finished = !a.lead && data.status === 'completed' && ['running', 'waiting'].includes(a.data.status);
      if (finished && ((data.tools ?? 0) >= 10 || (a.workFrom && Date.now() - a.workFrom >= HARD_MS))) celebrate();
      a.data = data;
      if (data.status !== 'completed') {
        a.doneAt = 0;
        if (a.lounge && !a.lead) backToWork(a);
      }
    }
    for (const id of [...actors.keys()]) {
      const a = actors.get(id);
      if (wanted.has(id) || a.leaving) continue;
      if (!a.lead) {
        remove(id);
        continue;
      }
      if (selected === id) select(null);
      a.lounge = null;
      setProp(a, null);
      freeDesk(a);
      a.leaving = true;
      a.path = [...pathIn(a.spot, true).reverse().slice(1), DOOR_OUT.clone()];
    }
    firstSync = false;
  }

  /* --- ayrıntı kartı */
  let cardKey = '';
  function greeting(data) {
    if (data.status === 'waiting') return '🙏 İzninizi bekliyorum';
    if (data.status === 'failed') return '😿 Bir şeyler ters gitti…';
    if (data.status === 'completed') return '😺 Buyrun? İşim bitti, raporum hazır';
    return data.kind === 'lead' ? '😺 Buyrun, nasıl yardımcı olabilirim?' : "😺 Buyrun? İstekleriniz müdürden geçiyor";
  }

  // Kameranın hedefi kedinin yüzü: kedinin önüne geçer, aradaki eşyalar kırpılır.
  const facePos = new THREE.Vector3();
  function aimAtFace(a) {
    const yaw = a.lounge?.phase === 'do' ? a.lounge.spot.yaw : a.cat.root.rotation.y;
    a.cat.head.getWorldPosition(facePos);
    const az = near(yaw + 0.12);
    const h = 2.1;
    const base = Math.max(13.2, 20.5 / (host.clientWidth / host.clientHeight || 1));
    // Sağdaki kart yüzü kapatmasın diye hedef biraz sağa kayar.
    const shift = host.clientWidth > 640 ? (140 * h) / host.clientHeight : 0;
    Object.assign(goal, {
      az, el: 0.14, zoom: base / h, near: 39.25,
      tx: facePos.x + Math.cos(az) * shift,
      ty: facePos.y + 0.12,
      tz: facePos.z - Math.sin(az) * shift,
    });
  }

  /* --- ses: dosya yok, tarayıcıda üretilir; varsayılan kapalı */
  const soundBtn = $('sound');
  let soundOn = localStorage.getItem('sound') === 'on';
  let audio = null;
  const wake = () => {
    if (!soundOn) return;
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
  };
  function labelSound() {
    soundBtn.classList.toggle('off', !soundOn);
    soundBtn.title = tx(soundOn ? 'Sesler açık (kapatmak için tıkla)' : 'Sesleri aç');
    soundBtn.setAttribute('aria-label', soundBtn.title);
  }
  labelSound();
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    localStorage.setItem('sound', soundOn ? 'on' : 'off');
    labelSound();
    wake();
    meow();
  });
  // Ayarlar ekranından açıp kapatma.
  window.addEventListener('office:sound', (e) => {
    soundOn = e.detail;
    labelSound();
    wake();
  });
  window.addEventListener('pointerdown', wake);
  function tone(type, points, length, volume, delay = 0) {
    if (!soundOn || audio?.state !== 'running') return;
    const at = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    points.forEach(([when, hz], i) => osc.frequency[i ? 'linearRampToValueAtTime' : 'setValueAtTime'](hz, at + when));
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.05, length / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  const meow = () => tone('triangle', [[0, 520], [0.14, 880], [0.45, 430]], 0.5, 0.12);
  const keyClick = () => tone('square', [[0, 1400 + Math.random() * 900]], 0.018, 0.012);
  const fanfare = () => [523, 659, 784, 1047].forEach((hz, i) => tone('triangle', [[0, hz]], 0.28, 0.09, i * 0.13));
  let nextKey = 0;

  /* --- kutlama: zor bir iş bitince konfeti, herkes zıplar */
  let partyUntil = 0;
  const confetti = [];
  const confettiMats = [0xe0524c, 0x378add, 0x2fa866, 0xffd23f, 0xd4537e, 0x8b7cf6].map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
  function celebrate() {
    const now = performance.now() / 1000;
    if (now < partyUntil) return;
    partyUntil = now + 4;
    for (let i = 0; i < 220; i++) {
      const m = new THREE.Mesh(G.plane, confettiMats[i % confettiMats.length]);
      m.scale.set(0.09, 0.14, 1);
      m.position.set(-7 + Math.random() * 14, 2.5 + Math.random() * 3, -5 + Math.random() * 10);
      m.userData = { fall: 0.7 + Math.random() * 0.9, spin: 2 + Math.random() * 6, drift: Math.random() * 6 };
      scene.add(m);
      confetti.push(m);
    }
    fanfare();
    setTimeout(meow, 600);
  }
  function moveConfetti(t, dt) {
    for (const m of confetti) {
      const u = m.userData;
      if (m.position.y > 0.03) {
        m.position.y -= u.fall * dt;
        m.position.x += Math.sin(t * 2 + u.drift) * dt * 0.3;
        m.rotation.x += u.spin * dt;
        m.rotation.y += u.spin * dt * 0.6;
      }
    }
    if (confetti.length && t > partyUntil + 2) for (const m of confetti.splice(0)) scene.remove(m);
  }

  /* --- iki kedi aynı köşede denk gelirse sohbet eder ya da birlikte oynar */
  let chat = null;
  let nextChat = 0;
  function mingle(t) {
    nextChat ||= t + 8;
    if (chat && (t > chat.until || chat.pair.some((a) => a.lounge?.phase !== 'do'))) chat = null;
    if (chat || t < nextChat) return;
    nextChat = t + 6;
    // Kendi masasında olmayan, birbirine yakın iki kedi yeter.
    const idle = [...actors.values()].filter((a) => a.lounge?.phase === 'do' && !['desk', 'bed', 'tree'].includes(a.lounge.spot.type));
    const near = (a, b) => b !== a && a.cat.root.position.distanceTo(b.cat.root.position) < 2.7;
    for (const first of [...idle].sort((a, b) => (b.lounge.act === 'game') - (a.lounge.act === 'game'))) {
      const group = idle.filter((b) => near(first, b));
      if (!group.length) continue;
      const second = pickOne(group);
      let lines = pickOne(CHATS);
      if (first.lounge.act === 'game' && second.lounge.spot.type === 'sofa') {
        second.lounge.act = 'game';
        second.lounge.until = first.lounge.until;
        setProp(second, 'game');
        lines = ['🎮 Gel, iki kişilik oynayalım', '😼 Kaybedince ağlama'];
      }
      chat = { pair: [first, second], lines, from: t, until: t + 7 };
      nextChat = t + 20 + Math.random() * 15;
      return;
    }
  }

  // Ter damlaları: uzun süren işte başın iki yanından süzülür.
  function sweat(a, on, t) {
    if (on && !a.sweat) {
      const mat = std(0x7ecbff, 0.2, 0, { emissive: 0x3aa0ff, emissiveIntensity: 0.5 });
      a.sweat = [-1, 1].map((sx) => mesh(a.cat.head, G.sphere, mat, [sx * 0.3, 0.1, 0.12], [0.035, 0.055, 0.035], null, { cast: false }));
    }
    if (!a.sweat) return;
    a.sweat.forEach((drop, i) => {
      drop.visible = on;
      drop.position.y = 0.16 - ((t * 0.7 + i * 0.5) % 1) * 0.3;
    });
  }

  function renderCard() {
    const a = actors.get(selected);
    cardEl.hidden = !a;
    if (!a) return;
    const d = a.data;
    const key = JSON.stringify([english(), selected, d.name, d.status, d.lines, d.approvals, d.report, a.leaving]);
    if (key === cardKey) return;
    cardKey = key;
    const s = spec(d.role);
    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const head = el('header');
    const av = el('span', 'avatar');
    av.dataset.role = d.role;
    const title = el('div');
    title.append(el('strong', '', d.name), el('small', '', `${s.cat} · ${tx(s.breed)}`));
    const close = el('button', 'icon', '×');
    close.type = 'button';
    close.title = tx('Kartı kapat');
    close.addEventListener('click', () => select(null));
    head.append(av, title, close);
    const pill = el('span', `pill ${d.status}`, tx(a.leaving ? 'ofisten çıkıyor' : STATE_LABEL[d.status] ?? d.status));
    const list = el('ul');
    for (const line of d.lines.filter(Boolean)) list.append(el('li', '', line));
    const look = el('p', 'look', `${tx('Görünüm')}: ${tx(s.look)}`);
    const send = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
    const action = (cls, text, onclick) => {
      const b = el('button', cls, tx(text));
      b.type = 'button';
      b.addEventListener('click', onclick);
      return b;
    };
    const asks = (d.approvals ?? []).map((ap) => {
      const box = el('div', 'ask');
      const row = el('div', 'card-actions');
      if (ap.question) row.append(action('primary', 'Soruyu cevapla', () => send('office:answer', { id: ap.id, kind: 'question' })));
      else {
        row.append(action('primary', 'İzin ver', () => send('office:answer', { id: ap.id, kind: 'allow' })));
        if (ap.remember) row.append(action('', 'Bu oturumda sorma', () => send('office:answer', { id: ap.id, kind: 'always' })));
        row.append(action('danger', 'Reddet', () => send('office:answer', { id: ap.id, kind: 'deny' })));
        if (!ap.app) row.append(action('', 'Terminale bırak', () => send('office:answer', { id: ap.id, kind: 'terminal' })));
      }
      box.append(el('p', 'mono', ap.text), row);
      return box;
    });
    const report = d.report ? [action('ghost', 'Akışı oku', () => send('office:report', selected))] : [];
    const write = [action('primary', 'Terminali aç', () => send('office:terminal', d.session))];
    cardEl.replaceChildren(head, pill, ...asks, list, look, ...write, ...report);
  }

  /* --- döngü */
  const tmp = new THREE.Vector3();
  const camFlat = new THREE.Vector3();
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let last = performance.now();

  renderer.setAnimationLoop((now) => {
    if (!host.clientWidth) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const t = now / 1000;

    // kamerayı hedefe yumuşakça taşı
    if (selected) aimAtFace(actors.get(selected));
    const k = 1 - Math.exp(-dt * 10);
    for (const key of Object.keys(view)) view[key] += (goal[key] - view[key]) * k;
    frame();
    const front = Math.cos(view.az) > -0.05;
    const side = Math.sin(view.az) > -0.05;
    for (const o of room.backWall) o.visible = front;
    for (const o of room.leftWall) o.visible = side;

    if (window.officeActors !== seen) {
      seen = window.officeActors;
      if (seen) sync(seen);
    }

    let nearDoor = false;
    let playing = false;
    let typists = 0;
    mingle(t);
    moveConfetti(t, dt);
    for (const [id, a] of actors) {
      const { cat, data } = a;
      const p = cat.root.position;
      const st = data.status;

      // seçili kedi yüz yüze dururken yerinden kıpırdamaz
      const facingMe = selected === id;

      // bitti → biraz bekle, molaya çık
      if (st === 'completed' && !a.lead && !a.leaving && !a.lounge && !a.path.length && !facingMe) {
        a.doneAt ||= t;
        if (t - a.doneAt > 3.5) relax(a);
      }
      if (a.lead && !a.leaving) {
        if (st !== 'idle' || a.path.length) {
          a.idleSince = 0;
          if (a.lounge) {
            a.lounge = null;
            setProp(a, null);
          }
        } else if (!a.lounge && !facingMe) {
          a.idleSince ||= t;
          if (t - a.idleSince > 6) deskBreak(a, t);
        }
      }
      if (a.lounge && !a.path.length && !facingMe) stepBreak(a, t);

      // yürüme (oturuyorsa önce ayağa kalk)
      const standing = a.path.length > 0 && a.sit > 0.05;

      const next = a.path[0];
      let walking = false;
      if (next && !standing && !facingMe) {
        tmp.copy(next).sub(p);
        tmp.y = 0;
        const dist = tmp.length();
        const speed = 2.3;
        if (dist <= dt * speed) {
          p.copy(next);
          a.path.shift();
          if (!a.path.length && a.leaving) {
            gone.add(id);
            remove(id);
            continue;
          }
        } else {
          p.addScaledVector(tmp.normalize(), dt * speed);
          walking = true;
          const yaw = Math.atan2(tmp.x, tmp.z);
          cat.root.rotation.y += wrap(yaw - cat.root.rotation.y) * Math.min(1, dt * 12);
        }
      }
      if (Math.hypot(p.x - DOOR_X, p.z + 6.0) < 1.7) nearDoor = true;

      const doing = a.lounge?.phase === 'do' ? a.lounge.act : null;
      const brewing = a.lounge?.phase === 'brew';
      const seated = !a.path.length && !a.leaving && (!a.lounge || (!!doing && a.lounge.spot.sit));
      a.sit += ((seated ? 1 : 0) - a.sit) * Math.min(1, dt * 6);
      const facing = brewing ? COFFEE.yaw : doing ? a.lounge.spot.yaw : seated ? 0 : null;
      if (facing !== null) cat.root.rotation.y += wrap(facing - cat.root.rotation.y) * Math.min(1, dt * 8);
      const sit = a.sit;
      const s = cat.spec;
      const tt = t + a.phase;

      // gövde: oturma yüksekliği, duruş eğimi, yürüme sekmesi, agy süzülmesi
      // çalışma süresi (sunucu verirse onunki)
      if (st === 'running' || st === 'waiting') a.workFrom = data.since || a.workFrom || Date.now();
      else a.workFrom = 0;
      const long = st === 'running' && a.workFrom && Date.now() - a.workFrom > LONG_MS;
      const slumped = st === 'failed' && sit > 0.9;
      const chatting = chat?.pair.includes(a) ? chat : null;
      const party = t < partyUntil && st !== 'failed'; // hata alan kutlamaya katılmaz
      const hover = data.role === 'agy' ? 0.14 + Math.sin(tt * 2.2) * 0.05 : 0;
      const bob = walking ? Math.abs(Math.sin(tt * 10)) * 0.04 : 0;
      const inBed = doing === 'nap' && a.lounge.spot.type === 'bed';
      const jump = party && !walking ? Math.abs(Math.sin(tt * 8)) * 0.16 : 0;
      cat.body.position.y = sit * (inBed ? -0.12 : 0.2) + bob + hover + jump;
      cat.body.position.z = sit * -0.02;
      const typing = sit > 0.9 && st === 'running';
      const lean = (s.lean ?? 0) * sit + (typing ? 0.04 : 0);
      cat.body.rotation.x = lean + (walking ? 0.06 : 0) + (slumped ? 0.4 : doing === 'nap' ? 0.28 : doing === 'scratch' ? 0.12 : 0);

      // bacaklar
      const swing = walking ? Math.sin(tt * 10) * 0.75 : 0;
      cat.legs.forEach((leg, i) => {
        const dangle = data.role === 'agy' ? Math.sin(tt * 3 + i) * 0.12 : 0;
        leg.rotation.x = walking ? swing * (i ? 1 : -1) : -Math.PI / 2 * sit + dangle;
      });
      // kollar: yazma, el sallama (izin bekliyor), dinlenme
      cat.arms.forEach((arm, i) => {
        let x = -0.15;
        let z = (i ? -1 : 1) * 0.12;
        if (walking) x = swing * (i ? -0.8 : 0.8);
        else if (st === 'waiting' && sit > 0.5 && i === 1) {
          x = -2.7;
          z = -0.35 + Math.sin(tt * 7) * 0.35;
        } else if (typing) x = -1.15 + Math.sin(tt * (data.role === 'backend' ? 22 : data.role === 'codex' ? 9 : 15) + i * 2.1) * 0.16;
        else if (sit > 0.5) x = data.role === 'test' && i === 0 ? -1.0 : -0.95;
        if (data.role === 'test' && i === 0 && !typing) x = Math.min(x, -0.6);
        // mola duruşları
        const inward = (i ? -1 : 1);
        if (a.prop && doing !== 'coffee' && ['phone', 'read', 'game'].includes(a.lounge?.act) && !walking) {
          x = -1.1 + (doing === 'game' ? Math.sin(tt * 13 + i * 3) * 0.05 : 0);
          z = inward * -0.22;
        } else if (a.prop && a.lounge?.act === 'coffee' && i === 1) {
          x = !walking && doing && tt % 5 < 1.2 ? -2.0 : -1.0;
          z = -0.12;
        } else if (doing === 'scratch') x = -2.1 + Math.sin(tt * 9 + i * Math.PI) * 0.55;
        else if (doing === 'bored' && tt % 9 < 1.6 && i === 1) {
          x = -2.0; // esnerken pati ağzında
          z = -0.5;
        }
        if (brewing) x = -1.35 + Math.sin(tt * 6 + i) * 0.12;
        if (facingMe && i === 1 && t - faceSince < 1.8) {
          x = -2.5; // selam
          z = -0.35 + Math.sin(t * 9) * 0.35;
        }
        if (slumped) x = -1.35;
        if (party && !walking) {
          x = -2.8;
          z = (i ? 1 : -1) * 0.35 + Math.sin(tt * 10) * 0.2;
        }
        arm.rotation.x += (x - arm.rotation.x) * Math.min(1, dt * 14);
        arm.rotation.z = z;
      });
      // baş: yazarken ekrana, beklerken kameraya, boşta etrafa bakar
      camFlat.set(camera.position.x - p.x, 0, camera.position.z - p.z);
      let headYaw = 0;
      let headTilt = 0;
      if (facingMe || st === 'waiting' || (!walking && st === 'completed' && !doing)) headYaw = wrap(Math.atan2(camFlat.x, camFlat.z) - cat.root.rotation.y);
      else if (typing) headYaw = -0.32 + Math.sin(tt * 0.7) * 0.05;
      else if (doing === 'phone' || doing === 'read' || doing === 'nap') headYaw = Math.sin(tt * 0.6) * 0.07;
      else if (doing === 'game' || doing === 'scratch') headYaw = Math.sin(tt * 1.4) * 0.12;
      else if (!walking) headYaw = Math.sin(tt * (doing === 'bored' ? 0.9 : 0.5)) * 0.6;
      if (chatting && !facingMe) {
        const other = chatting.pair.find((x) => x !== a).cat.root.position;
        headYaw = wrap(Math.atan2(other.x - p.x, other.z - p.z) - cat.root.rotation.y);
      }
      if (data.role === 'frontend') headTilt = Math.sin(tt * 1.3) * 0.12 + 0.1;
      cat.head.rotation.y += (THREE.MathUtils.clamp(headYaw, -0.9, 0.9) - cat.head.rotation.y) * Math.min(1, dt * 5);
      cat.head.rotation.z = headTilt;
      const yawning = doing === 'bored' && tt % 9 < 1.6;
      let pitch = typing ? 0.12 : st === 'idle' && data.role !== 'lead' ? 0.18 : 0;
      if (doing === 'phone' || doing === 'read') pitch = 0.3;
      if (doing === 'nap') pitch = 0.4 + Math.sin(tt * 1.4) * 0.05;
      if (yawning) pitch = -0.3;
      if (slumped) pitch = 0.6;
      if (facingMe) {
        pitch = 0;
        cat.head.rotation.z = 0.12 + Math.sin(t * 1.5) * 0.05;
      }
      cat.head.rotation.x = pitch;
      // göz kırpma
      if (tt > a.blinkAt) a.blinkAt = tt + 2.5 + Math.random() * 3;
      let blink = a.blinkAt - tt < 0.12 ? 0.1 : st === 'idle' && data.role !== 'lead' && sit > 0.9 ? 0.35 : 1;
      if (doing === 'nap' || yawning || slumped) blink = 0.1;
      // yüz yüze: tatlı tatlı çift kırpar
      if (facingMe) blink = (t % 2.2 < 0.12) || (t % 2.2 > 0.26 && t % 2.2 < 0.38) ? 0.08 : 1.1;
      cat.eyes.scale.y += (blink - cat.eyes.scale.y) * Math.min(1, dt * 30);
      // kulak oynatma
      cat.ears.forEach((ear, i) => (ear.rotation.x = Math.max(0, Math.sin(tt * 1.7 + i * 2)) ** 8 * 0.4));
      // kuyruk
      cat.tail.forEach((seg, i) => {
        if (i === 0) {
          seg.rotation.x = walking ? -0.55 : sit > 0.5 ? -0.5 : -1.0;
          seg.rotation.z = Math.sin(tt * (st === 'waiting' ? 5 : 1.8)) * 0.35;
        } else {
          seg.rotation.x = walking ? 0.12 : 0.22;
          seg.rotation.z = Math.sin(tt * 2.2 - i * 0.6) * 0.18;
        }
      });
      if (cat.extra.prop) cat.extra.prop.rotation.y += dt * (walking || typing ? 16 : 6);

      // durum halkası ve balon
      const color = STATE_COLOR[a.leaving ? 'completed' : st] ?? STATE_COLOR.idle;
      cat.ring.material.color.set(color);
      cat.ring.material.opacity = st === 'waiting' ? 0.45 + Math.sin(tt * 6) * 0.35 : st === 'running' ? 0.55 : 0.35;
      cat.ring.scale.setScalar(st === 'waiting' ? 1.1 + Math.sin(tt * 6) * 0.08 : 1.05);
      const bubble = BUBBLES[st];
      cat.bubble.visible = !!bubble && !walking && !facingMe && !a.lounge && (st !== 'idle' || data.role !== 'lead');
      if (bubble && cat.bubble.material.map !== bubble) cat.bubble.material.map = bubble;
      cat.bubble.position.y = 1.85 * s.scale + sit * 0.2 + hover + Math.sin(tt * 4) * 0.05;
      cat.bubble.material.opacity = st === 'idle' ? 0.75 : 1;

      if (a.prop && a.prop.parent === cat.arms[1]) a.prop.rotation.x = -cat.arms[1].rotation.x; // fincan dik dursun
      if (doing === 'game' && a.lounge.spot.type === 'sofa') playing = true;
      if (typing) typists++;
      sweat(a, !!long, tt);
      // masa: ekran ve eşya canlandırması
      if (a.desk) {
      const screenMode = sit < 0.5 ? 'off' : st === 'waiting' ? 'waiting' : st === 'failed' ? 'failed' : st === 'running' ? 'running' : 'idle';
      const scr = a.desk.screen;
      if (screenMode !== scr.mode || (screenMode === 'running' && t - scr.last > 0.3)) {
        if (screenMode === 'running') scr.line++;
        scr.mode = screenMode;
        scr.last = t;
        drawScreen(scr, screenMode, ROLE_COLOR[data.role] ?? '#888', t);
      }
      a.desk.props?.traverse((o) => {
        if (o.userData.float) o.position.y = 1.0 + Math.sin(tt * 2) * 0.05;
        if (o.userData.blink) o.material.emissiveIntensity = typing ? 1 + Math.sin(tt * 18) * 1 : 0.6;
      });
      }

      // HTML etiketi
      cat.head.getWorldPosition(tmp);
      tmp.y += 0.5 * s.scale;
      if (cat.bubble.visible) tmp.y += 0.45;
      const v = tmp.project(camera);
      const x = ((v.x + 1) / 2) * host.clientWidth;
      const y = ((1 - v.y) / 2) * host.clientHeight;
      a.at = { x, y };
      a.tag.style.zIndex = String(1000 - Math.round(v.z * 500));
      a.tag.classList.toggle('selected', selected === id);
      a.tag.dataset.status = a.leaving ? 'completed' : st;
      if (a.tag.children[1].textContent !== data.name) a.tag.children[1].textContent = data.name;
      const lab = a.leaving
        ? 'çıkıyor'
        : a.lounge
          ? doing ? BREAKS[doing].label : { toCoffee: 'kahveye gidiyor', brew: 'kahve alıyor', go: 'molaya gidiyor' }[a.lounge.phase]
          : walking
            ? 'geliyor'
            : long ? 'çalışıyor · uzadı' : STATE_LABEL[st] ?? st;
      if (a.tag.children[2].textContent !== tx(lab)) a.tag.children[2].textContent = tx(lab);

      // konuşma balonu
      let words = '';
      if (a.leaving && a.lead) words = '📦 Kutumu topladım, görüşürüz';
      else if (facingMe) words = greeting(data);
      else if (party) words = '🎉';
      else if (chatting) {
        const turn = t - chatting.from < 3.2 ? 0 : 1;
        if (chatting.pair[turn] === a) words = chatting.lines[turn];
      } else if (doing || long || slumped) {
        const mood = doing ?? (slumped ? 'failed' : 'long');
        if (a.sayFor !== mood) Object.assign(a, { sayFor: mood, sayAt: t + 0.6, line: '' });
        if (t >= a.sayAt) {
          const lines = doing ? BREAKS[doing].lines : slumped ? ['😿 Olmadı…', '🫠 Kafam masada'] : ['😅 Uzun sürdü bu', '💦 Az kaldı… galiba'];
          if (!a.line) a.line = pickOne(lines);
          words = a.line;
          if (t > a.sayAt + 3.5) {
            a.line = '';
            a.sayAt = t + 5 + Math.random() * 8;
          }
        }
      } else Object.assign(a, { sayFor: null, line: '' });
      words = tx(words);
      a.say.hidden = !words;
      if (words) a.tag.style.zIndex = String(Number(a.tag.style.zIndex) + 2000);
      if (a.say.textContent !== words) a.say.textContent = words;
    }

    // etiketleri yerleştir: alttakinden başla, çakışanı yukarı it
    const placed = [];
    for (const a of [...actors.values()].filter((x) => x.at).sort((p, q) => q.at.y - p.at.y)) {
      const w = a.tag.offsetWidth;
      const h = a.tag.offsetHeight + 2;
      let { x, y } = a.at;
      for (let hit = true; hit; ) {
        const other = placed.find((o) => Math.abs(o.x - x) < (o.w + w) / 2 && y > o.y - o.h && y - h < o.y);
        if (other) y = other.y - other.h;
        hit = !!other;
      }
      placed.push({ x, y, w, h });
      a.tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }

    // televizyon: biri oynuyorsa oyun, yoksa kapalı
    if (playing || tvOn) {
      if (!playing || t - tvAt > 0.08) {
        tvAt = t;
        const c = TEX.tv.image;
        drawTv(c.getContext('2d'), c.width, c.height, playing ? t : null);
        TEX.tv.needsUpdate = true;
        tvOn = playing;
      }
    }

    // klavye tıkırtısı
    if (typists && t > nextKey) {
      keyClick();
      nextKey = t + (0.05 + Math.random() * 0.22) / Math.min(typists, 3);
    }

    // kapı, raf ışıkları, saat
    room.door.rotation.y += ((nearDoor ? -1.35 : 0) - room.door.rotation.y) * Math.min(1, dt * 6);
    room.leds.forEach((m, i) => (m.material.emissiveIntensity = Math.sin(t * (2 + (i % 5)) + i * 1.7) > 0.2 ? 1.8 : 0.15));
    const date = new Date();
    room.minHand.rotation.z = -((date.getMinutes() + date.getSeconds() / 60) / 60) * Math.PI * 2;
    room.hourHand.rotation.z = -(((date.getHours() % 12) + date.getMinutes() / 60) / 12) * Math.PI * 2;

    renderCard();
    emptyEl.hidden = actors.size > 0;
    renderer.render(scene, camera);
  });
}

try {
  main();
} catch (e) {
  console.error(e);
  emptyEl.hidden = false;
  emptyEl.textContent = tx('3D sahne açılamadı (WebGL gerekli).');
}
