// EMBERFALL DUEL — an original turn-based card duel.
// You and the Ember Warden each start at 30 life. Every turn you gain energy,
// draw cards and play flame / tide / thorn / star cards: strike, shield, mend,
// draw. Chaining cards of the same suit in one turn builds COMBO, and every
// combo step adds +1 damage to your strikes. First to reduce the other to 0
// life wins. Mouse: click a card, click END TURN. Keys: 1-7 play, Space ends
// the turn, Enter starts / restarts, M mutes. No network, no libraries.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
let scale = 1, ox = 0, oy = 0, dpr = 1;

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  scale = Math.min(innerWidth / W, innerHeight / H);
  ox = (innerWidth - W * scale) / 2;
  oy = (innerHeight - H * scale) / 2;
}
addEventListener('resize', resize); resize();

// ---------- deterministic rng (seeded for screenshots) ----------
const params = new URLSearchParams(location.search);
let seed = (parseInt(params.get('seed') || '7', 10) >>> 0) || 7;
function rnd() { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; }
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// ---------- cards ----------
const SUITS = {
  flame: { name: 'FLAME', glyph: '▲', c1: '#ff9a3d', c2: '#e63b2e', dark: '#5c1408', glow: 'rgba(255,122,40,.55)' },
  tide:  { name: 'TIDE',  glyph: '●', c1: '#4dd8ff', c2: '#2563eb', dark: '#0a2450', glow: 'rgba(56,189,248,.55)' },
  thorn: { name: 'THORN', glyph: '◆', c1: '#a3e635', c2: '#15803d', dark: '#123d1e', glow: 'rgba(132,204,22,.5)' },
  star:  { name: 'STAR',  glyph: '★', c1: '#fde68a', c2: '#d97706', dark: '#4a2c05', glow: 'rgba(250,204,21,.55)' },
};
// cost, name, suit, kind, amount, text
const POOL = [
  [1,'Ember Jab','flame','hit',4,'Deal 4 damage'],
  [1,'Cinder Flick','flame','hit',3,'Deal 3, draw 1'],
  [2,'Flame Lance','flame','hit',7,'Deal 7 damage'],
  [3,'Pyre Blast','flame','hit',11,'Deal 11 damage'],
  [2,'Ash Veil','flame','shield',8,'Gain 8 shield'],
  [1,'Tide Dart','tide','hit',3,'Deal 3, gain 3 shield'],
  [2,'Wave Slam','tide','hit',6,'Deal 6 damage'],
  [1,'Mist Guard','tide','shield',6,'Gain 6 shield'],
  [2,'Deep Current','tide','draw',2,'Draw 2 cards'],
  [3,'Tidal Mend','tide','heal',8,'Restore 8 life'],
  [1,'Thorn Prick','thorn','hit',4,'Deal 4 damage'],
  [2,'Briar Wall','thorn','shield',9,'Gain 9 shield'],
  [2,'Vine Lash','thorn','hit',5,'Deal 5, gain 4 shield'],
  [3,'Wild Bloom','thorn','heal',10,'Restore 10 life'],
  [1,'Seed Spark','thorn','draw',1,'Draw 1, gain 2 shield'],
  [1,'Star Bolt','star','hit',5,'Deal 5 damage'],
  [2,'Comet Fall','star','hit',8,'Deal 8 damage'],
  [2,'Astral Ward','star','shield',7,'Gain 7 shield, draw 1'],
  [3,'Nova Wish','star','heal',7,'Restore 7, draw 1'],
  [0,'Kindling','flame','energy',1,'Gain 1 energy'],
];
function makeDeck() {
  const deck = [];
  for (let r = 0; r < 2; r++) for (const p of POOL)
    deck.push({ cost: p[0], name: p[1], suit: p[2], kind: p[3], amt: p[4], text: p[5], id: deck.length });
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return deck;
}

// ---------- state ----------
let screen = 'title'; // title | play | win | loss
let P, E, turn, phase, message, comboSuit, comboCount, hover = -1, mouse = { x: -99, y: -99 };
let particles = [], floaters = [], shake = 0, flash = 0, t = 0, muted = false, busyUntil = 0;
let log = [];

function fighter(name, title) {
  return { name, title, hp: 30, maxHp: 30, shield: 0, energy: 3, maxEnergy: 3, deck: makeDeck(), hand: [], discard: [] };
}
function draw(f, n) {
  for (let i = 0; i < n; i++) {
    if (!f.deck.length) { f.deck = f.discard; f.discard = []; for (let k = f.deck.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [f.deck[k], f.deck[j]] = [f.deck[j], f.deck[k]]; } }
    if (f.deck.length && f.hand.length < 7) f.hand.push(f.deck.pop());
  }
}
function startGame() {
  P = fighter('YOU', 'Ember Duelist'); E = fighter('EMBER WARDEN', 'Keeper of the Ash Gate');
  turn = 1; phase = 'player'; comboSuit = null; comboCount = 0; log = [];
  draw(P, 5); draw(E, 5);
  message = 'Your move — click a card, or press 1–5.';
  screen = 'play'; say(message);
}
function say(s) { statusEl.textContent = s; }
function addLog(s) { log.unshift(s); log = log.slice(0, 4); }

function burst(x, y, color, n = 26, speed = 3.4) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, v = (0.4 + rnd()) * speed;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.2, life: 1, decay: 0.012 + rnd() * 0.02, r: 2 + rnd() * 4, color });
  }
}
function floater(x, y, text, color, big = false) {
  floaters.push({ x, y, text, color, life: 1, big });
}

// ---------- tiny synth ----------
let AC = null;
function tone(freq, dur = 0.12, type = 'triangle', vol = 0.12, slide = 0) {
  if (muted) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), AC.currentTime + dur);
    g.gain.setValueAtTime(vol, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
  } catch (e) { /* silent */ }
}

// ---------- rules ----------
function damage(target, amt, x, y) {
  const blocked = Math.min(target.shield, amt);
  target.shield -= blocked;
  const through = amt - blocked;
  target.hp = Math.max(0, target.hp - through);
  if (through > 0) { floater(x, y, '-' + through, '#ff5a4d', true); shake = Math.min(10, 3 + through); burst(x, y + 30, '#ffb03d', 30, 4); tone(160, 0.18, 'sawtooth', 0.1, -90); }
  else { floater(x, y, 'BLOCKED', '#9fd8ff'); tone(520, 0.1, 'sine', 0.08); }
  if (blocked > 0 && through > 0) floater(x, y + 34, 'shield -' + blocked, '#9fd8ff');
}
function checkEnd() {
  if (E.hp <= 0) { screen = 'win'; burst(W / 2, 300, '#ffd166', 120, 6); tone(523, .2); setTimeout(() => tone(659, .2), 140); setTimeout(() => tone(784, .35), 280); say('Victory. The Ash Gate opens.'); return true; }
  if (P.hp <= 0) { screen = 'loss'; flash = 1; tone(220, .5, 'sawtooth', .1, -140); say('Defeat. The embers fade.'); return true; }
  return false;
}
function playCard(f, foe, idx, isPlayer) {
  const card = f.hand[idx];
  if (!card || card.cost > f.energy) { if (isPlayer) { message = 'Not enough energy for ' + (card ? card.name : 'that') + '.'; say(message); tone(180, .1, 'square', .06); } return false; }
  f.energy -= card.cost;
  f.hand.splice(idx, 1); f.discard.push(card);
  const fx = isPlayer ? 880 : 400, fy = isPlayer ? 215 : 470;
  const sx = isPlayer ? 400 : 880, sy = isPlayer ? 470 : 215;
  let extra = '';
  if (isPlayer) {
    if (comboSuit === card.suit) comboCount++; else { comboSuit = card.suit; comboCount = 1; }
  }
  const comboBonus = isPlayer && card.kind === 'hit' ? Math.max(0, comboCount - 1) : 0;
  if (card.kind === 'hit') damage(foe, card.amt + comboBonus, fx, fy);
  if (card.kind === 'shield') { f.shield += card.amt; floater(sx, sy - 40, '+' + card.amt + ' SHIELD', '#9fd8ff'); burst(sx, sy, '#7dd3fc', 18, 2.4); tone(440, .14, 'sine', .09, 160); }
  if (card.kind === 'heal') { const h = Math.min(card.amt, f.maxHp - f.hp); f.hp += h; floater(sx, sy - 40, '+' + h + ' LIFE', '#8dff9a', true); burst(sx, sy, '#86efac', 24, 2.6); tone(587, .2, 'sine', .09, 200); }
  if (card.kind === 'draw') { draw(f, card.amt); floater(sx, sy - 40, 'DRAW ' + card.amt, '#fde68a'); tone(740, .12, 'triangle', .08, 220); }
  if (card.kind === 'energy') { f.energy += card.amt; floater(sx, sy - 40, '+1 ENERGY', '#ffd166'); tone(880, .12, 'triangle', .08, 240); }
  if (card.name === 'Cinder Flick' || card.name === 'Astral Ward' || card.name === 'Nova Wish') draw(f, 1);
  if (card.name === 'Tide Dart') f.shield += 3;
  if (card.name === 'Vine Lash') f.shield += 4;
  if (card.name === 'Seed Spark') f.shield += 2;
  if (comboBonus) extra = '  COMBO +' + comboBonus + '!';
  addLog((isPlayer ? 'You' : 'Warden') + ' played ' + card.name + extra);
  message = (isPlayer ? 'You play ' : 'Warden plays ') + card.name + '.' + extra;
  say(message);
  return true;
}
function endTurn() {
  if (screen !== 'play' || phase !== 'player' || t < busyUntil) return;
  phase = 'enemy'; comboSuit = null; comboCount = 0;
  message = 'The Ember Warden stirs…'; say(message);
  busyUntil = t + 0.7;
  setTimeout(enemyTurn, 650);
}
function enemyTurn() {
  if (screen !== 'play') return;
  E.maxEnergy = Math.min(6, 3 + Math.floor(turn / 2));
  E.energy = E.maxEnergy; E.shield = Math.floor(E.shield / 2);
  draw(E, 1);
  let guard = 0;
  const step = () => {
    if (screen !== 'play') return;
    // simple AI: heal when low, else biggest affordable hit, else shield/draw
    const afford = E.hand.map((c, i) => [c, i]).filter(([c]) => c.cost <= E.energy);
    if (!afford.length || guard++ > 6) { finishEnemy(); return; }
    let choice = null;
    if (E.hp <= 11) choice = afford.filter(([c]) => c.kind === 'heal').sort((a, b) => b[0].amt - a[0].amt)[0];
    if (!choice) choice = afford.filter(([c]) => c.kind === 'hit').sort((a, b) => b[0].amt - a[0].amt)[0];
    if (!choice) choice = afford.sort((a, b) => b[0].cost - a[0].cost)[0];
    playCard(E, P, choice[1], false);
    if (checkEnd()) return;
    setTimeout(step, 620);
  };
  step();
}
function finishEnemy() {
  if (checkEnd()) return;
  turn++;
  P.maxEnergy = Math.min(6, 3 + Math.floor(turn / 2));
  P.energy = P.maxEnergy; P.shield = Math.floor(P.shield / 2);
  draw(P, 1);
  phase = 'player';
  message = 'Turn ' + turn + ' — your move.';
  say(message);
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(s, x, y, size, color, align = 'center', weight = 800, font = 'Georgia, "Times New Roman", serif') {
  ctx.font = weight + ' ' + size + 'px ' + font;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}
const UI = '"Segoe UI", system-ui, -apple-system, sans-serif';

const stars = Array.from({ length: 130 }, () => ({ x: rnd() * W, y: rnd() * H * 0.75, r: 0.6 + rnd() * 1.8, p: rnd() * 6.28 }));
const embers = Array.from({ length: 46 }, () => ({ x: rnd() * W, y: rnd() * H, r: 1 + rnd() * 3, s: 0.25 + rnd() * 0.8, p: rnd() * 6.28 }));

function background() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#160b2e'); g.addColorStop(0.45, '#2a1038'); g.addColorStop(0.78, '#3d1226'); g.addColorStop(1, '#12081c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // moon + halo
  const mg = ctx.createRadialGradient(1085, 108, 10, 1085, 108, 190);
  mg.addColorStop(0, 'rgba(255,214,150,.85)'); mg.addColorStop(0.25, 'rgba(255,170,90,.28)'); mg.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = mg; ctx.fillRect(860, -90, 450, 400);
  ctx.beginPath(); ctx.arc(1085, 108, 46, 0, 6.29); ctx.fillStyle = '#ffe3b3'; ctx.fill();
  ctx.beginPath(); ctx.arc(1066, 94, 40, 0, 6.29); ctx.fillStyle = 'rgba(42,16,56,.92)'; ctx.fill();
  for (const s of stars) {
    ctx.globalAlpha = 0.35 + 0.55 * Math.abs(Math.sin(t * 0.9 + s.p));
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.29); ctx.fillStyle = '#ffe9c9'; ctx.fill();
  }
  ctx.globalAlpha = 1;
  // distant spires
  ctx.fillStyle = 'rgba(18,8,34,.9)';
  ctx.beginPath(); ctx.moveTo(0, 470);
  const peaks = [[0,470],[90,330],[150,430],[235,285],[320,440],[430,360],[540,455],[660,320],[770,445],[880,350],[985,450],[1090,300],[1180,430],[1280,360],[1280,470]];
  for (const [x, y] of peaks) ctx.lineTo(x, y);
  ctx.closePath(); ctx.fill();
  // table felt
  const tg = ctx.createRadialGradient(W/2, 430, 80, W/2, 430, 640);
  tg.addColorStop(0, '#4a1e4d'); tg.addColorStop(0.55, '#33133d'); tg.addColorStop(1, '#1c0a28');
  ctx.beginPath(); ctx.ellipse(W/2, 452, 585, 252, 0, 0, 6.29); ctx.fillStyle = tg; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,190,110,.5)'; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(W/2, 452, 548, 222, 0, 0, 6.29);
  ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,190,110,.22)'; ctx.stroke();
  // rising embers
  for (const e of embers) {
    const y = ((e.y - t * 22 * e.s) % H + H) % H;
    const x = e.x + Math.sin(t * 1.4 + e.p) * 14;
    ctx.globalAlpha = 0.25 + 0.6 * Math.abs(Math.sin(t * 2 + e.p));
    ctx.beginPath(); ctx.arc(x, y, e.r, 0, 6.29); ctx.fillStyle = '#ffb03d'; ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawCard(x, y, w, h, card, opts = {}) {
  const s = SUITS[card.suit];
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  if (opts.rot) ctx.rotate(opts.rot);
  ctx.translate(-w / 2, -h / 2);
  if (opts.glow) { ctx.shadowColor = s.glow; ctx.shadowBlur = 34; }
  ctx.shadowColor = opts.glow ? s.glow : 'rgba(0,0,0,.55)';
  ctx.shadowBlur = opts.glow ? 34 : 16; ctx.shadowOffsetY = 8;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#fff8ec'); g.addColorStop(0.55, '#f7e8cf'); g.addColorStop(1, '#ecd9b8');
  rr(0, 0, w, h, 16); ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = opts.glow ? 4 : 2.5; ctx.strokeStyle = s.c2; ctx.stroke();
  // art window
  const ag = ctx.createLinearGradient(0, 34, 0, h * 0.58);
  ag.addColorStop(0, s.c1); ag.addColorStop(1, s.dark);
  rr(10, 36, w - 20, h * 0.37, 10); ctx.fillStyle = ag; ctx.fill();
  ctx.save(); rr(10, 36, w - 20, h * 0.37, 10); ctx.clip();
  // suit art: big glyph + rays + ground glow
  ctx.globalAlpha = 0.25; ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.moveTo(w / 2, 36 + h * 0.21);
    const a = (i / 7) * 6.28 + 0.4;
    ctx.lineTo(w / 2 + Math.cos(a) * w, 36 + h * 0.21 + Math.sin(a) * w);
    ctx.lineTo(w / 2 + Math.cos(a + 0.16) * w, 36 + h * 0.21 + Math.sin(a + 0.16) * w);
    ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = 1;
  text(s.glyph, w / 2, 38 + h * 0.21, h * 0.3, 'rgba(255,255,255,.96)');
  ctx.beginPath(); ctx.ellipse(w / 2, 36 + h * 0.37, w * 0.42, 12, 0, 0, 6.29);
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fill();
  ctx.restore();
  // cost gem
  ctx.beginPath(); ctx.arc(24, 24, 17, 0, 6.29);
  const cg = ctx.createRadialGradient(18, 17, 2, 24, 24, 18);
  cg.addColorStop(0, '#bfe9ff'); cg.addColorStop(1, '#1d6fe0');
  ctx.fillStyle = cg; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#eaf6ff'; ctx.stroke();
  text(String(card.cost), 24, 25, 20, '#ffffff', 'center', 900, UI);
  // suit tag
  text(s.name, w - 12, 20, 12, s.c2, 'right', 900, UI);
  // name + text + amount badge
  text(card.name, w / 2, h * 0.62, Math.min(19, w * 0.125), '#33210f');
  ctx.font = '600 13.5px ' + UI; ctx.fillStyle = '#5d4630'; ctx.textAlign = 'center';
  const words = card.text.split(' '); let line = '', ly = h * 0.62 + 26;
  for (const word of words) {
    if (ctx.measureText(line + word).width > w - 24 && line) { ctx.fillText(line.trim(), w / 2, ly); ly += 17; line = ''; }
    line += word + ' ';
  }
  ctx.fillText(line.trim(), w / 2, ly);
  const badge = card.kind === 'hit' ? '⚔ ' + card.amt : card.kind === 'shield' ? '🛡 ' + card.amt : card.kind === 'heal' ? '♥ ' + card.amt : card.kind === 'draw' ? '✦ ' + card.amt : '◆ ' + card.amt;
  rr(w / 2 - 34, h - 34, 68, 24, 12); ctx.fillStyle = s.c2; ctx.fill();
  text(badge, w / 2, h - 21, 15, '#ffffff', 'center', 900, UI);
  if (opts.dim) { rr(0, 0, w, h, 16); ctx.fillStyle = 'rgba(24,12,36,.55)'; ctx.fill(); }
  ctx.restore();
}
function drawCardBack(x, y, w, h, rot = 0) {
  ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(rot); ctx.translate(-w / 2, -h / 2);
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 7;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#4c1d95'); g.addColorStop(0.55, '#2a1060'); g.addColorStop(1, '#170a38');
  rr(0, 0, w, h, 14); ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = 2.5; ctx.strokeStyle = '#c9a24d'; ctx.stroke();
  rr(9, 9, w - 18, h - 18, 10); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(201,162,77,.65)'; ctx.stroke();
  text('✦', w / 2, h / 2 - 6, 44, '#e8c476');
  text('EMBERFALL', w / 2, h / 2 + 34, 11, 'rgba(232,196,118,.85)', 'center', 900, UI);
  ctx.restore();
}

function portrait(x, y, r, foe) {
  ctx.save();
  ctx.shadowColor = foe ? 'rgba(255,90,60,.55)' : 'rgba(90,200,255,.5)'; ctx.shadowBlur = 30;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29);
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, 6, x, y, r);
  if (foe) { g.addColorStop(0, '#7c2d12'); g.addColorStop(1, '#1c0a1e'); }
  else { g.addColorStop(0, '#155e75'); g.addColorStop(1, '#101a3a'); }
  ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0; ctx.lineWidth = 3.5; ctx.strokeStyle = foe ? '#ff9a3d' : '#67e8f9'; ctx.stroke();
  ctx.clip();
  if (foe) {
    // horned warden silhouette
    ctx.fillStyle = '#12061c';
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.95, r * 0.78, r * 0.72, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y + r * 0.08, r * 0.42, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#ffb03d'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - r * 0.34, y - r * 0.22); ctx.quadraticCurveTo(x - r * 0.85, y - r * 0.75, x - r * 0.62, y - r * 1.0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + r * 0.34, y - r * 0.22); ctx.quadraticCurveTo(x + r * 0.85, y - r * 0.75, x + r * 0.62, y - r * 1.0); ctx.stroke();
    const flick = 0.75 + 0.25 * Math.sin(t * 7);
    ctx.fillStyle = 'rgba(255,190,80,' + flick + ')';
    ctx.beginPath(); ctx.ellipse(x - r * 0.17, y + r * 0.05, 5.5, 8, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + r * 0.17, y + r * 0.05, 5.5, 8, 0, 0, 6.29); ctx.fill();
  } else {
    ctx.fillStyle = '#0b1226';
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.98, r * 0.75, r * 0.7, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y + r * 0.05, r * 0.4, 0, 6.29); ctx.fill();
    // hood + star clasp
    ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y + r * 0.02, r * 0.52, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    text('★', x, y + r * 0.62, 26, '#fde68a');
    ctx.fillStyle = '#a5f3fc';
    ctx.beginPath(); ctx.ellipse(x - r * 0.16, y + r * 0.03, 5, 7.5, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + r * 0.16, y + r * 0.03, 5, 7.5, 0, 0, 6.29); ctx.fill();
  }
  ctx.restore();
}

function lifeBar(x, y, w, f, foe) {
  rr(x, y, w, 26, 13); ctx.fillStyle = 'rgba(10,4,20,.72)'; ctx.fill();
  ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,220,170,.55)'; ctx.stroke();
  const frac = Math.max(0, f.hp / f.maxHp);
  if (frac > 0) {
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    if (foe) { g.addColorStop(0, '#f97316'); g.addColorStop(1, '#dc2626'); }
    else { g.addColorStop(0, '#22c55e'); g.addColorStop(1, '#84cc16'); }
    rr(x + 3, y + 3, (w - 6) * frac, 20, 10); ctx.fillStyle = g; ctx.fill();
  }
  text('♥ ' + f.hp + ' / ' + f.maxHp, x + w / 2, y + 14, 16, '#ffffff', 'center', 900, UI);
  if (f.shield > 0) {
    rr(x + w + 8, y + 1, 88, 24, 12); ctx.fillStyle = '#1d4ed8'; ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = '#bfdbfe'; ctx.stroke();
    text('🛡 ' + f.shield, x + w + 52, y + 14, 15, '#ffffff', 'center', 900, UI);
  }
}
function energyPips(x, y, f) {
  for (let i = 0; i < f.maxEnergy; i++) {
    ctx.beginPath(); ctx.arc(x + i * 30, y, 12, 0, 6.29);
    if (i < f.energy) {
      const g = ctx.createRadialGradient(x + i * 30 - 4, y - 5, 2, x + i * 30, y, 13);
      g.addColorStop(0, '#d9f4ff'); g.addColorStop(1, '#1d6fe0'); ctx.fillStyle = g;
    } else ctx.fillStyle = 'rgba(30,20,55,.85)';
    ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = i < f.energy ? '#eaf6ff' : 'rgba(160,170,220,.4)'; ctx.stroke();
  }
  text('ENERGY ' + f.energy + '/' + f.maxEnergy, x + f.maxEnergy * 30 + 8, y + 1, 14, '#bfe3ff', 'left', 900, UI);
}

function fanCards(cx, cy, s = 1) {
  const demo = [POOL[3], POOL[17], POOL[13], POOL[8], POOL[1]].map(p => ({ cost: p[0], name: p[1], suit: p[2], kind: p[3], amt: p[4], text: p[5] }));
  demo.forEach((c, i) => {
    const rot = (i - 2) * 0.17, lift = Math.abs(i - 2) * 16;
    drawCard(cx + (i - 2) * 118 * s - 75 * s, cy + lift * s - 105 * s, 150 * s, 210 * s, c, { rot, glow: i === 2 });
  });
}
function bigButton(x, y, w, h, label, sub) {
  const hov = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
  ctx.save();
  ctx.shadowColor = 'rgba(255,150,50,.65)'; ctx.shadowBlur = hov ? 36 : 22;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, hov ? '#ffb03d' : '#f59e0b'); g.addColorStop(1, '#c2410c');
  rr(x, y, w, h, 18); ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0; ctx.lineWidth = 2.5; ctx.strokeStyle = '#ffe3b3'; ctx.stroke();
  text(label, x + w / 2, y + h / 2 - (sub ? 11 : 0), 27, '#2a1203', 'center', 900, UI);
  if (sub) text(sub, x + w / 2, y + h / 2 + 20, 14, 'rgba(42,18,3,.8)', 'center', 700, UI);
  ctx.restore();
  return hov;
}

function drawTitle() {
  background();
  text('A TINY CARD DUEL BENEATH A BURNING MOON', W / 2, 74, 16, '#f3c98a', 'center', 900, UI);
  ctx.save();
  ctx.shadowColor = 'rgba(255,140,40,.8)'; ctx.shadowBlur = 42;
  text('EMBERFALL', W / 2, 148, 104, '#fff3da');
  ctx.restore();
  text('D U E L', W / 2, 222, 52, '#ffb03d');
  fanCards(W / 2, 415, 0.92);
  text('Strike with flame, guard with tide, mend with thorn, wish on stars.', W / 2, 566, 21, '#f7e3c2', 'center', 600, UI);
  text('Chain one suit to build COMBO — every step adds +1 damage. First to 0 life falls.', W / 2, 596, 18, '#d9c6f5', 'center', 600, UI);
  bigButton(W / 2 - 170, 622, 340, 68, '▶  BEGIN THE DUEL', 'click or press Enter');
}
function drawEnd(win) {
  background();
  fanCards(W / 2, 470, 0.78);
  ctx.fillStyle = win ? 'rgba(30,16,4,.45)' : 'rgba(8,4,20,.62)';
  ctx.fillRect(0, 0, W, H);
  text(win ? '✦  VICTORY  ✦' : 'THE EMBERS FADE', W / 2, 150, 88, win ? '#ffd166' : '#b8a6d9');
  text(win ? 'The Ember Warden kneels. The Ash Gate swings open.' : 'The Warden keeps the gate… this time.', W / 2, 224, 24, '#f7e3c2', 'center', 600, UI);
  if (P && E) {
    text('YOU  ♥ ' + P.hp + '        WARDEN  ♥ ' + E.hp + '        TURNS  ' + turn, W / 2, 272, 22, '#ffffff', 'center', 900, UI);
  }
  bigButton(W / 2 - 170, 590, 340, 68, win ? '↻  DUEL AGAIN' : '↻  TRY AGAIN', 'click or press Enter');
}

const CARD_W = 140, CARD_H = 196;
function handLayout(n) {
  const gap = Math.min(150, (900) / Math.max(1, n));
  const total = gap * (n - 1) + CARD_W;
  const x0 = 692 - total / 2;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * gap, y: 500 + Math.abs(i - (n - 1) / 2) * 7, rot: (i - (n - 1) / 2) * 0.045 }));
}
function drawPlay() {
  background();
  // foe zone
  portrait(1012, 140, 58, true);
  text(E.name, 1012, 218, 23, '#ffd9b0');
  text(E.title, 1012, 242, 13.5, '#d9c6f5', 'center', 700, UI);
  lifeBar(892, 258, 240, E, true);
  energyPips(914, 308, E);
  // foe hand (backs, count visible)
  const en = E.hand.length;
  for (let i = 0; i < en; i++) {
    const x = 545 - (en - 1) * 47 + i * 94;
    drawCardBack(x - 42, 58 + Math.abs(i - (en - 1) / 2) * 6, 84, 118, (i - (en - 1) / 2) * 0.06);
  }
  text('WARDEN HAND × ' + en, 545, 196, 14, '#f3c98a', 'center', 900, UI);
  // decks
  drawCardBack(96, 120, 84, 118, -0.06);
  text('WARDEN DECK ' + E.deck.length, 138, 258, 13, '#d9c6f5', 'center', 800, UI);
  drawCardBack(1100, 392, 84, 118, 0.06);
  text('YOUR DECK ' + P.deck.length, 1142, 530, 13, '#d9c6f5', 'center', 800, UI);
  text('DISCARD ' + P.discard.length, 1142, 552, 13, '#9a8ab8', 'center', 700, UI);
  // centre banner
  rr(430, 330, 420, 44, 22); ctx.fillStyle = 'rgba(12,5,26,.78)'; ctx.fill();
  ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,190,110,.6)'; ctx.stroke();
  text('TURN ' + turn + (phase === 'player' ? '  ·  YOUR MOVE' : '  ·  WARDEN'), 640, 353, 19, '#ffd9b0', 'center', 900, UI);
  if (comboCount >= 2) {
    rr(520, 384, 240, 38, 19); ctx.fillStyle = SUITS[comboSuit].c2; ctx.fill();
    text('COMBO ×' + comboCount + '  ' + SUITS[comboSuit].name + '  +' + (comboCount - 1) + ' DMG', 640, 404, 16, '#ffffff', 'center', 900, UI);
  }
  text(message, 640, 448, 19, '#fff3da', 'center', 700, UI);
  // log
  log.forEach((s, i) => text(s, 70, 288 + i * 24, 14.5, 'rgba(233,220,255,' + (0.9 - i * 0.2) + ')', 'left', 600, UI));
  // player zone
  portrait(138, 408, 48, false);
  text(P.name, 138, 472, 22, '#d8f6ff');
  lifeBar(24, 490, 196, P, false);
  energyPips(46, 542, P);
  text('SHIELD halves each turn · M mute', 70, 692, 13, 'rgba(200,185,235,.75)', 'left', 600, UI);
  // player hand
  const layout = handLayout(P.hand.length);
  layout.forEach((pos, i) => {
    const card = P.hand[i];
    const afford = card.cost <= P.energy && phase === 'player';
    const lift = hover === i && phase === 'player' ? 34 : 0;
    drawCard(pos.x, pos.y - lift, CARD_W, CARD_H, card, { rot: lift ? 0 : pos.rot, glow: hover === i && afford, dim: !afford });
    // key hint
    ctx.beginPath(); ctx.arc(pos.x + CARD_W - 16, pos.y - lift + CARD_H - 16, 13, 0, 6.29);
    ctx.fillStyle = 'rgba(12,5,26,.85)'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = '#f3c98a'; ctx.stroke();
    text(String(i + 1), pos.x + CARD_W - 16, pos.y - lift + CARD_H - 15, 14, '#ffd9b0', 'center', 900, UI);
  });
  // end turn
  const bx = 1074, by = 596, bw = 178, bh = 62;
  const hov = mouse.x >= bx && mouse.x <= bx + bw && mouse.y >= by && mouse.y <= by + bh;
  ctx.save();
  ctx.shadowColor = phase === 'player' ? 'rgba(255,150,50,.6)' : 'rgba(0,0,0,.4)';
  ctx.shadowBlur = hov && phase === 'player' ? 32 : 16;
  const g = ctx.createLinearGradient(0, by, 0, by + bh);
  if (phase === 'player') { g.addColorStop(0, hov ? '#ffb03d' : '#f59e0b'); g.addColorStop(1, '#c2410c'); }
  else { g.addColorStop(0, '#4b3a63'); g.addColorStop(1, '#2c1e42'); }
  rr(bx, by, bw, bh, 16); ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0; ctx.lineWidth = 2.4; ctx.strokeStyle = '#ffe3b3'; ctx.stroke();
  text(phase === 'player' ? 'END TURN  ⏎' : 'WARDEN…', bx + bw / 2, by + bh / 2 - 9, 22, phase === 'player' ? '#2a1203' : '#cbbce8', 'center', 900, UI);
  text('Space', bx + bw / 2, by + bh / 2 + 16, 13, phase === 'player' ? 'rgba(42,18,3,.75)' : '#9a8ab8', 'center', 700, UI);
  ctx.restore();
}

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b0714'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.translate(ox, oy); ctx.scale(scale, scale);
  if (shake > 0) { ctx.translate((rnd() - 0.5) * shake, (rnd() - 0.5) * shake); shake *= 0.86; if (shake < 0.2) shake = 0; }
  if (screen === 'title') drawTitle();
  else if (screen === 'play') drawPlay();
  else drawEnd(screen === 'win');
  // particles + floaters
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fillStyle = p.color; ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of floaters) {
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 8;
    text(f.text, f.x, f.y, f.big ? 40 : 21, f.color, 'center', 900, UI);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  if (flash > 0) { ctx.fillStyle = 'rgba(255,60,40,' + flash * 0.35 + ')'; ctx.fillRect(0, 0, W, H); flash *= 0.9; }
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
  particles = particles.filter(p => (p.life -= p.decay) > 0);
  for (const p of particles) { p.x += p.vx; p.y += p.vy; p.vy += 0.05; }
  floaters = floaters.filter(f => (f.life -= dt * 0.55) > 0);
  for (const f of floaters) f.y -= dt * 46;
  render();
  requestAnimationFrame(frame);
}

// ---------- input ----------
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
}
canvas.addEventListener('pointermove', (e) => {
  mouse = toGame(e); hover = -1;
  if (screen === 'play') {
    handLayout(P.hand.length).forEach((pos, i) => {
      if (mouse.x >= pos.x && mouse.x <= pos.x + CARD_W && mouse.y >= pos.y - 34 && mouse.y <= pos.y + CARD_H) hover = i;
    });
  }
});
canvas.addEventListener('pointerdown', (e) => {
  mouse = toGame(e);
  if (screen === 'title' || screen === 'win' || screen === 'loss') { startGame(); tone(660, .12, 'triangle', .09, 200); return; }
  if (phase !== 'player' || t < busyUntil) return;
  if (mouse.x >= 1074 && mouse.x <= 1252 && mouse.y >= 596 && mouse.y <= 658) { endTurn(); return; }
  const layout = handLayout(P.hand.length);
  for (let i = layout.length - 1; i >= 0; i--) {
    const pos = layout[i];
    if (mouse.x >= pos.x && mouse.x <= pos.x + CARD_W && mouse.y >= pos.y - 34 && mouse.y <= pos.y + CARD_H) {
      if (playCard(P, E, i, true)) checkEnd();
      return;
    }
  }
});
addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') { muted = !muted; message = muted ? 'Sound off.' : 'Sound on.'; return; }
  if (screen !== 'play') { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startGame(); } return; }
  if (phase !== 'player' || t < busyUntil) return;
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); endTurn(); return; }
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= P.hand.length) { if (playCard(P, E, n - 1, true)) checkEnd(); }
});

// ---------- screenshot states (?shot=start|play|win|loss) ----------
const shot = params.get('shot');
if (shot === 'play' || shot === 'win' || shot === 'loss') {
  startGame();
  // a lively mid-duel tableau, reached through the real rules where possible
  P.hp = 23; P.shield = 6; P.energy = 3; P.maxEnergy = 4;
  E.hp = 17; E.shield = 4; E.energy = 2; E.maxEnergy = 4;
  turn = 4; comboSuit = 'flame'; comboCount = 2;
  const want = ['Pyre Blast', 'Flame Lance', 'Tidal Mend', 'Briar Wall', 'Comet Fall'];
  P.hand = want.map(name => { const p = POOL.find(c => c[1] === name); return { cost: p[0], name: p[1], suit: p[2], kind: p[3], amt: p[4], text: p[5] }; });
  E.hand = E.hand.slice(0, 4);
  message = 'Combo burning — one more flame card hits for +2!';
  addLog('You played Ember Jab');
  addLog('Warden played Briar Wall');
  addLog('You played Flame Lance  COMBO +1!');
  hover = 1;
  burst(880, 230, '#ffb03d', 34, 3.6);
  floater(880, 180, '-8', '#ff5a4d', true);
  if (shot === 'win' || shot === 'loss') { floaters = []; particles = []; }
  if (shot === 'win') { E.hp = 0; P.hp = 14; screen = 'win'; burst(W / 2, 300, '#ffd166', 90, 5.5); }
  if (shot === 'loss') { P.hp = 0; E.hp = 9; screen = 'loss'; }
}
requestAnimationFrame(frame);
