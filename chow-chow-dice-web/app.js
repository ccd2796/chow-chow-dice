import * as fb from './fb.js';

// ---------- Firebase ----------
const firebaseConfig = {
  apiKey: 'AIzaSyDQFZwKJp4QlssHaU68qIz0xhshpDlH0BM',
  authDomain: 'chow-chow-says.firebaseapp.com',
  databaseURL: 'https://chow-chow-says-default-rtdb.firebaseio.com',
  projectId: 'chow-chow-says',
  storageBucket: 'chow-chow-says.firebasestorage.app',
  messagingSenderId: '992567106444',
  appId: '1:992567106444:web:b4c0d8d6f96f812be294a9'
};
const fbApp = fb.initializeApp(firebaseConfig);
const auth = fb.getAuth(fbApp);
const db = fb.getDatabase(fbApp);
const R = (p) => fb.ref(db, p);

// ---------- Game constants ----------
const MV = { up: ['↑', 0, -1], down: ['↓', 0, 1], left: ['←', -1, 0], right: ['→', 1, 0], p1: ['1', -1, -1], p2: ['2', 1, -1], p3: ['3', -1, 1], p4: ['4', 1, 1] };
const MOVE_IDS = Object.keys(MV);
const KEYS = ['p1', 'up', 'p2', 'left', 'back', 'right', 'p3', 'down', 'p4'];
const DIFF = { facil: ['Fácil', 0.8], media: ['Media', 0.9], dificil: ['Difícil', 0.96] };
const COLORS = ['#1d4ed8', '#166534', '#9f1239', '#7c4a03'];
const LIVES = 5, MAX_PLAYERS = 4, START_LEN = 3;
const T = { DEMO_LEAD: 600, DEMO_STEP: 750, DEMO_TAIL: 200, START: 900, GRACE: 900, DANCE_LEAD: 300, DANCE_STEP: 700, DANCE_TAIL: 300, PUN_LEAD: 200, STRIKE: 750, AFTER_HIT: 1100, AFTER_CLEAN: 1400, FLICK: 140 };
const SPR = {};
['idle', 'up', 'down', 'left', 'right', 'p1', 'p2', 'p3', 'p4', 'hurt', 'out', 'hold', 'bonk'].forEach((k) => { SPR[k] = 'assets/chow-' + k + '.webp'; });
const inputDur = (round, n) => Math.round((5 + n * Math.max(0, 0.7 - round / 10)) * 1000);
const rnd = (not) => { const k = MOVE_IDS.filter((x) => x !== not); return k[Math.floor(Math.random() * k.length)]; };

// ---------- Small helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const S = {
  uid: null, offset: 0, code: null, room: null, unsub: null, joinedAt: null, inRoom: false,
  name: store.get('ccd-name') || '', muted: store.get('ccd-muted') === '1',
  fired: new Set(), my: { round: 0, moves: [] }, hostSent: {}, built: '', prev: new Map(), wake: null
};
const now = () => Date.now() + S.offset;

// ---------- Screens ----------
const SCREENS = ['loading', 'home', 'invite', 'lobby', 'game'];
let view = 'loading';
function show(v) {
  if (view === v) return;
  view = v;
  SCREENS.forEach((s) => $('s-' + s).classList.toggle('on', s === v));
  if (v === 'game') { fit(); keepAwake(true); } else { keepAwake(false); music.stop(); }
  updateSoundBtn();
}

// ---------- Audio ----------
const sfx = {
  ctx: null, hitBuf: null,
  hitData: fetch('assets/hit.mp3').then((r) => r.arrayBuffer()).catch(() => null),
  unlock() {
    try {
      if (!this.ctx) { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.ctx.onstatechange = updateSoundBtn; }
      if (this.ctx.state !== 'running') this.ctx.resume();
      if (!this.hitBuf && !this.decoding) {
        this.decoding = true;
        this.hitData.then((b) => { if (b) this.ctx.decodeAudioData(b.slice(0), (buf) => { this.hitBuf = buf; }, () => {}); });
      }
    } catch (e) {}
    setTimeout(updateSoundBtn, 300);
  },
  ok() { return this.ctx && this.ctx.state === 'running'; },
  tone(f, t, d, type, vol, to) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + d + 0.02);
  },
  flick() { if (!this.ok()) return; try { this.tone(1800, this.ctx.currentTime, 0.05, 'triangle', 0.35, 300); } catch (e) {} },
  hit() {
    if (!this.ok() || !this.hitBuf) return;
    try { const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = this.hitBuf; g.gain.value = 0.9; s.connect(g); g.connect(this.ctx.destination); s.start(); } catch (e) {}
  },
  bonk() {
    if (!this.ok()) return;
    try {
      const c = this.ctx, t = c.currentTime;
      this.tone(480, t, 0.14, 'sine', 0.55, 85);
      this.tone(240, t, 0.09, 'triangle', 0.3, 70);
      const n = c.createBufferSource(), b = c.createBuffer(1, Math.floor(c.sampleRate * 0.04), c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const lp = c.createBiquadFilter(), g = c.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 1800; g.gain.value = 0.35;
      n.buffer = b; n.connect(lp); lp.connect(g); g.connect(c.destination); n.start(t);
    } catch (e) {}
  }
};
const music = {
  timer: null,
  beat(i, t) {
    const bass = { 0: 82.4, 3: 82.4, 6: 98, 7: 110, 10: 123.5, 14: 73.4, 16: 110, 19: 110, 22: 130.8, 23: 146.8, 26: 98, 30: 92.5 };
    if (bass[i]) sfx.tone(bass[i], t, 0.2, 'triangle', 0.12);
    const k = i % 16;
    if (k === 0 || k === 7 || k === 10) sfx.tone(130, t, 0.12, 'sine', 0.16, 45);
    if (k === 4 || k === 12) sfx.tone(220, t, 0.07, 'triangle', 0.07, 120);
    if (k % 2 === 0) sfx.tone(7000, t, 0.02, 'square', 0.008);
    if (k === 2 || k === 11) (i < 16 ? [329.6, 392, 493.9] : [440, 523.3, 659.3]).forEach((f) => sfx.tone(f, t, 0.1, 'sine', 0.025));
  },
  start() {
    if (this.timer || !sfx.ok()) return;
    const c = sfx.ctx;
    this.i = 0; this.next = c.currentTime + 0.05;
    this.timer = setInterval(() => {
      try {
        while (this.next < c.currentTime + 0.2) { this.beat(this.i % 32, Math.max(this.next, c.currentTime)); this.next += (this.i % 2 ? 0.14 : 0.17); this.i++; }
      } catch (e) {}
    }, 50);
  },
  stop() { clearInterval(this.timer); this.timer = null; }
};
function updateSoundBtn() { $('sound').classList.toggle('hidden', !(view === 'game' && !sfx.ok())); }
$('sound').addEventListener('click', () => sfx.unlock());
document.addEventListener('pointerdown', () => { if (sfx.ctx && sfx.ctx.state !== 'running') sfx.unlock(); }, { passive: true });

// ---------- Screen wake lock ----------
async function keepAwake(on) {
  try {
    if (on && !S.wake && navigator.wakeLock) { S.wake = await navigator.wakeLock.request('screen'); S.wake.addEventListener('release', () => { S.wake = null; }); }
    if (!on && S.wake) { S.wake.release(); S.wake = null; }
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && view === 'game') keepAwake(true); });

// ---------- Rooms ----------
const genCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
const linkFor = (code) => location.origin + location.pathname + '?sala=' + code;
function players(r) {
  return Object.entries((r && r.players) || {}).map(([uid, p]) => ({ uid, name: cleanName(p && p.name) || 'Jugador', joinedAt: (p && typeof p.joinedAt === 'number') ? p.joinedAt : Infinity }))
    .sort((a, b) => a.joinedAt - b.joinedAt || (a.uid < b.uid ? -1 : 1));
}
const hostName = (r) => { const p = players(r).find((x) => x.uid === r.host); return p ? p.name : 'el anfitrión'; };
const pcsOf = (r) => { const p = (r && r.pcs) || []; return [0, 1, 2].map((i) => (DIFF[p[i]] ? p[i] : 'media')); };
function seatsPreview(r) {
  const hs = players(r).slice(0, MAX_PLAYERS).map((p) => ({ kind: 'human', uid: p.uid, name: p.name }));
  const pcs = pcsOf(r).slice(0, MAX_PLAYERS - hs.length).map((d, i) => ({ kind: 'pc', diff: d, idx: i, name: 'PC' + (i + 1) + ' ' + DIFF[d][0] }));
  return hs.concat(pcs);
}

function readName(inputId, msgId) {
  const n = cleanName($(inputId).value);
  if (!n) { $(msgId).textContent = 'Escribe tu nombre (hasta 10 caracteres)'; $(inputId).focus(); return null; }
  S.name = n; store.set('ccd-name', n);
  $('name-home').value = n; $('name-inv').value = n;
  return n;
}

async function createRoom() {
  sfx.unlock();
  const name = readName('name-home', 'home-msg'); if (!name) return;
  $('create').disabled = true; $('home-msg').textContent = 'Creando sala…';
  try {
    for (let i = 0; i < 6; i++) {
      const code = genCode();
      try {
        await fb.update(R('rooms/' + code), { host: S.uid, createdAt: fb.serverTimestamp(), pcs: ['media', 'media', 'media'], ['players/' + S.uid]: { name, joinedAt: fb.serverTimestamp() } });
        $('home-msg').textContent = '';
        enterRoom(code);
        return;
      } catch (e) {
        if (!/permission/i.test(String(e && (e.code || e.message)))) throw e;
      }
    }
    $('home-msg').textContent = 'No se pudo crear la sala. Intenta otra vez.';
  } catch (e) {
    console.error(e);
    $('home-msg').textContent = 'No hay conexión con el servidor. Revisa tu internet.';
  } finally { $('create').disabled = false; }
}

async function joinRoom(code, msgId, inputId) {
  sfx.unlock();
  const name = readName(inputId, msgId); if (!name) return;
  $(msgId).textContent = 'Entrando…';
  try {
    const snap = await fb.get(R('rooms/' + code));
    if (!snap.exists()) { $(msgId).textContent = 'La sala ' + code + ' no existe o ya se cerró'; return; }
    const r = snap.val();
    const inGame = r.game && r.game.seats && r.game.seats.some((s) => s.uid === S.uid);
    if (!(r.players && r.players[S.uid]) && !inGame && players(r).length >= MAX_PLAYERS) { $(msgId).textContent = 'La sala está llena (4 jugadores)'; return; }
    await fb.set(R('rooms/' + code + '/players/' + S.uid), { name, joinedAt: (r.players && r.players[S.uid] && r.players[S.uid].joinedAt) || fb.serverTimestamp() });
    $(msgId).textContent = '';
    enterRoom(code);
  } catch (e) {
    console.error(e);
    $(msgId).textContent = 'No se pudo entrar. Revisa tu internet e intenta otra vez.';
  }
}

function enterRoom(code) {
  if (S.unsub) S.unsub();
  S.code = code; S.inRoom = true; S.room = null; S.fired.clear(); S.hostSent = {}; S.built = '';
  try { history.replaceState(null, '', '?sala=' + code); } catch (e) {}
  const pr = R('rooms/' + code + '/players/' + S.uid);
  fb.onDisconnect(pr).remove();
  S.unsub = fb.onValue(R('rooms/' + code), (snap) => {
    const r = snap.val();
    if (!r) { leaveLocal('La sala se cerró'); return; }
    S.room = r;
    if (r.players && r.players[S.uid]) S.joinedAt = r.players[S.uid].joinedAt;
    route();
  }, (err) => { console.error(err); leaveLocal('Se perdió el acceso a la sala'); });
}

function leaveLocal(msg) {
  if (S.unsub) S.unsub();
  S.unsub = null; S.inRoom = false; S.code = null; S.room = null; S.joinedAt = null;
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  $('home-msg').textContent = msg || '';
  show('home');
}

async function leaveRoom() {
  const r = S.room, code = S.code;
  if (!code) return;
  if (r && r.host === S.uid) {
    if (!confirm('¿Cerrar la sala para todos?')) return;
    leaveLocal('');
    try { await fb.remove(R('rooms/' + code)); } catch (e) { console.error(e); }
  } else {
    leaveLocal('');
    try { await fb.remove(R('rooms/' + code + '/players/' + S.uid)); } catch (e) { console.error(e); }
  }
}

// Re-register presence after reconnecting
function watchConnection() {
  fb.onValue(R('.info/connected'), (s) => {
    if (s.val() !== true || !S.inRoom || !S.code) return;
    const pr = R('rooms/' + S.code + '/players/' + S.uid);
    fb.onDisconnect(pr).remove();
    fb.set(pr, { name: S.name || 'Jugador', joinedAt: S.joinedAt || fb.serverTimestamp() }).catch(() => {});
  });
  fb.onValue(R('.info/serverTimeOffset'), (s) => { S.offset = Number(s.val()) || 0; });
}

// ---------- Routing ----------
function route() {
  const r = S.room; if (!r) return;
  const g = r.game;
  if (g && g.seats && (g.status === 'playing' || g.status === 'over')) { buildGame(g); show('game'); }
  else { S.fired.clear(); S.hostSent = {}; S.my = { round: 0, moves: [] }; renderLobby(); show('lobby'); }
}

// ---------- Lobby ----------
function renderLobby() {
  const r = S.room, host = r.host === S.uid;
  $('lobby-title').textContent = host ? 'Tu sala' : 'Sala de ' + hostName(r);
  $('lobby-code').textContent = S.code;
  $('lobby-link').textContent = linkFor(S.code).replace(/^https?:\/\//, '');
  const seats = seatsPreview(r);
  const humans = seats.filter((s) => s.kind === 'human').length;
  $('lobby-count').textContent = 'Jugadores ' + humans + '/4 · el resto son PC';
  $('seats').innerHTML = seats.map((s, i) => {
    const me = s.uid === S.uid;
    const sub = s.kind === 'pc' ? 'Computadora' : [s.uid === r.host ? 'Anfitrión' : 'Conectado', me ? 'tú' : ''].filter(Boolean).join(' · ');
    const diffs = s.kind === 'pc' ? '<div class="diffs" role="group" aria-label="Dificultad de ' + esc(s.name) + '">' + Object.keys(DIFF).map((k) =>
      '<button data-pc="' + s.idx + '" data-diff="' + k + '" aria-pressed="' + (s.diff === k) + '"' + (host ? '' : ' disabled') + '>' + DIFF[k][0] + '</button>').join('') + '</div>' : '';
    return '<div class="seat' + (me ? ' me' : '') + '"><div class="line"><span class="dot" style="background:' + COLORS[i] + '"></span><img src="' + SPR.idle + '" alt=""><div style="flex: 1; min-width: 0"><div class="nm" style="color:' + COLORS[i] + '">' + esc(s.name) + '</div><div class="muted" style="font-size: 12px">' + sub + '</div></div></div>' + diffs + '</div>';
  }).join('');
  $('start').classList.toggle('hidden', !host);
  $('wait').classList.toggle('hidden', host);
  $('wait').textContent = 'Esperando a que ' + hostName(r) + ' empiece la partida…';
}

async function startGame() {
  sfx.unlock();
  const r = S.room; if (!r || r.host !== S.uid) return;
  const seats = seatsPreview(r).map((s) => (s.kind === 'pc' ? { kind: 'pc', diff: s.diff, name: s.name } : { kind: 'human', uid: s.uid, name: s.name }));
  const seq = Array.from({ length: START_LEN }, () => rnd());
  $('start').disabled = true;
  try {
    await fb.remove(R('rooms/' + S.code + '/inputs'));
    await fb.set(R('rooms/' + S.code + '/game'), { status: 'playing', seats, cur: { round: 1, seq, t0: now() + 1500, inputDur: inputDur(1, seq.length), lives: seats.map(() => LIVES) } });
  } catch (e) { console.error(e); $('lobby-msg').textContent = 'No se pudo empezar. Intenta otra vez.'; }
  finally { $('start').disabled = false; }
}

// ---------- Timeline ----------
function tl(cur) {
  const n = cur.seq.length;
  const tStart = cur.t0 + T.DEMO_LEAD + n * T.DEMO_STEP + T.DEMO_TAIL;
  const tInput = tStart + T.START;
  return { n, tStart, tInput, tEnd: tInput + cur.inputDur };
}
function tlRes(res, n) {
  const tPun = res.danceAt + T.DANCE_LEAD + n * T.DANCE_STEP + T.DANCE_TAIL;
  const strikes = Math.max(0, ...(res.hits || [0]));
  const tPunEnd = tPun + (strikes ? T.PUN_LEAD + strikes * T.STRIKE : 0);
  return { tPun, strikes, tPunEnd, tNext: tPunEnd + (strikes ? T.AFTER_HIT : T.AFTER_CLEAN) };
}
const movesOf = (s) => (s ? String(s).split(',').filter(Boolean) : []);

// ---------- Host: drives the game ----------
function hostTick(t) {
  const r = S.room, g = r && r.game;
  if (!g || r.host !== S.uid || g.status !== 'playing' || !g.cur) return;
  const cur = g.cur, L = tl(cur), key = 'r' + cur.round;
  const res = g.res && g.res.round === cur.round ? g.res : null;
  if (!res && t >= L.tEnd + T.GRACE && !S.hostSent[key + 'res']) {
    S.hostSent[key + 'res'] = true;
    const inputs = r.inputs || {};
    const moves = g.seats.map((st, i) => {
      if (cur.lives[i] <= 0) return [];
      if (st.kind === 'pc') return cur.seq.map((s) => (Math.random() < DIFF[st.diff][1] ? s : rnd(s)));
      const inp = inputs[st.uid];
      return inp && inp.round === cur.round ? movesOf(inp.moves).slice(0, L.n) : [];
    });
    const hits = moves.map((m, i) => (cur.lives[i] <= 0 ? 0 : Math.min(cur.lives[i], cur.seq.filter((s, j) => m[j] !== s).length)));
    fb.set(R('rooms/' + S.code + '/game/res'), { round: cur.round, moves: moves.map((m) => m.join(',')), hits, livesAfter: cur.lives.map((l, i) => l - hits[i]), danceAt: now() + 500 })
      .catch((e) => { console.error(e); S.hostSent[key + 'res'] = false; });
    return;
  }
  if (res && !S.hostSent[key + 'next'] && t >= tlRes(res, L.n).tNext) {
    S.hostSent[key + 'next'] = true;
    const alive = res.livesAfter.map((l, i) => (l > 0 ? i : -1)).filter((i) => i >= 0);
    const upd = alive.length <= 1
      ? { status: 'over', winner: alive.length ? alive[0] : -1 }
      : { res: null, cur: { round: cur.round + 1, seq: cur.seq.concat([rnd()]), t0: now() + 300, inputDur: inputDur(cur.round + 1, L.n + 1), lives: res.livesAfter } };
    fb.update(R('rooms/' + S.code + '/game'), upd).catch((e) => { console.error(e); S.hostSent[key + 'next'] = false; });
  }
}

// ---------- Game view ----------
function buildGame(g) {
  const sig = S.code + '|' + g.seats.map((s) => s.kind + (s.uid || s.diff) + s.name).join('|');
  if (S.built === sig) return;
  S.built = sig; S.prev.clear();
  const me = g.seats.findIndex((s) => s.uid === S.uid);
  $('students').innerHTML = g.seats.map((s, i) =>
    '<div class="cell" id="cell' + i + '"><div class="mover" id="mv' + i + '"><img id="im' + i + '" src="' + SPR.idle + '" alt="' + esc(s.name) + '"></div>' +
    '<div class="lives" role="img" id="lv' + i + '">' + '<i></i>'.repeat(LIVES) + '</div>' +
    '<span class="tag' + (i === me ? ' me' : '') + '" style="color:' + COLORS[i] + '">' + esc(s.name) + '</span></div>').join('');
  $('keys').innerHTML = KEYS.map((k) => '<button data-k="' + k + '" class="' + (k === 'back' ? 'back' : (k[0] === 'p' ? 'num' : '')) + '" aria-label="' + (k === 'back' ? 'Borrar último paso' : 'Paso ' + MV[k][0]) + '">' + (k === 'back' ? '⌫' : MV[k][0]) + '</button>').join('');
  Object.values(SPR).forEach((src) => { const im = new Image(); im.src = src; });
  fit();
}

function setP(el, key, val, fn) { const k = el.id + key; if (S.prev.get(k) === val) return; S.prev.set(k, val); fn(val); }
function fire(key, at, t, fn) { if (S.fired.has(key)) return; S.fired.add(key); if (t - at < 300) fn(); }

function renderGame(t) {
  const r = S.room, g = r && r.game;
  if (!g || !g.cur || !g.seats) return;
  const cur = g.cur, L = tl(cur), n = L.n, host = r.host === S.uid;
  const res = g.res && g.res.round === cur.round ? g.res : null;
  const me = g.seats.findIndex((s) => s.uid === S.uid);
  if (S.my.round !== cur.round) S.my = { round: cur.round, moves: [] };
  const seats = g.seats.map((s, i) => ({ pose: cur.lives[i] > 0 ? 'idle' : 'out', off: [0, 0], dark: false, squash: false, lives: cur.lives[i] }));
  let mode = 'text', small = '', big = '', tPose = 'hold', tOff = [0, 0], inputOn = false, wantMusic = false;

  if (g.status === 'over') {
    mode = 'over';
    const lv = res ? res.livesAfter : cur.lives;
    seats.forEach((s, i) => { s.lives = lv[i]; s.pose = i === g.winner ? 'p4' : (lv[i] > 0 ? 'idle' : 'out'); });
  } else if (t < L.tStart) {
    const k = Math.floor((t - cur.t0 - T.DEMO_LEAD) / T.DEMO_STEP);
    if (k >= 0 && k < n) {
      const st = cur.t0 + T.DEMO_LEAD + k * T.DEMO_STEP, id = cur.seq[k];
      small = 'El profe dice · paso ' + (k + 1) + ' de ' + n; big = MV[id][0];
      if (t - st < T.FLICK) tOff = [MV[id][1], MV[id][2]];
      fire('d' + cur.round + '-' + k, st, t, () => sfx.flick());
    } else { small = 'Ronda ' + cur.round + ' · ' + n + ' pasos'; big = 'Atentos'; }
  } else if (t < L.tInput) {
    mode = 'start';
  } else if (t < L.tEnd) {
    mode = 'input'; inputOn = me >= 0 && cur.lives[me] > 0;
  } else if (!res || t < res.danceAt) {
    small = '¡Tiempo!'; big = '…';
  } else {
    const R2 = tlRes(res, n), mv = res.moves.map(movesOf);
    if (t < R2.tPun) {
      wantMusic = true;
      const k = Math.floor((t - res.danceAt - T.DANCE_LEAD) / T.DANCE_STEP);
      small = '¡A bailar!'; big = '♪';
      if (k >= 0 && k < n) {
        const st = res.danceAt + T.DANCE_LEAD + k * T.DANCE_STEP, id = cur.seq[k];
        small = '¡A bailar! · paso ' + (k + 1) + ' de ' + n; big = MV[id][0];
        seats.forEach((s, i) => {
          if (cur.lives[i] <= 0) return;
          const m = mv[i][k];
          if (MV[m]) { s.pose = m; if (t - st < T.FLICK) s.off = [MV[m][1], MV[m][2]]; }
          s.dark = m !== id;
        });
        if (id[0] === 'p') fire('h' + cur.round + '-' + k, st, t, () => sfx.hit());
      }
    } else if (R2.strikes && t < R2.tPunEnd) {
      mode = 'punish';
      const e = t - R2.tPun - T.PUN_LEAD, k = Math.floor(e / T.STRIKE), sub = e - k * T.STRIKE, down = e >= 0 && sub >= 320;
      if (e >= 0) { tPose = down ? 'bonk' : 'hold'; tOff = down ? [0, 1.2] : [0, -1]; }
      if (down) fire('b' + cur.round + '-' + k, R2.tPun + T.PUN_LEAD + k * T.STRIKE + 320, t, () => sfx.bonk());
      seats.forEach((s, i) => {
        if (cur.lives[i] <= 0) return;
        const done = e < 0 ? 0 : Math.min(res.hits[i], k + (down ? 1 : 0));
        s.lives = cur.lives[i] - done;
        if (done > 0) s.pose = 'hurt';
        if (down && sub < 520 && res.hits[i] > k) s.squash = true;
      });
    } else {
      seats.forEach((s, i) => { s.lives = res.livesAfter[i]; s.pose = s.lives > 0 ? 'idle' : 'out'; });
      small = ''; big = R2.strikes ? 'Siguiente ronda…' : '¡Nadie falló!';
    }
  }

  // music
  if (wantMusic && !S.muted) music.start(); else music.stop();

  // header
  setP($('round'), 'txt', 'Ronda ' + cur.round, (v) => { $('round').textContent = v; });
  setP($('music'), 'txt', S.muted ? 'Música: no' : 'Música: sí', (v) => { $('music').textContent = v; });

  // board
  const board = $('board');
  setP(board, 'mode', mode, (v) => { board.dataset.mode = v; });
  setP($('b-small'), 'txt', small, (v) => { $('b-small').textContent = v; });
  setP($('b-big'), 'txt', big, (v) => { $('b-big').textContent = v; });
  if (mode === 'input') {
    const typed = me < 0 ? 'Mirando la partida' : (cur.lives[me] <= 0 ? 'Estás fuera' : (S.my.moves.map((m) => MV[m][0]).join(' ') || '·'));
    setP($('b-typed'), 'txt', typed, (v) => { $('b-typed').textContent = v; });
    setP($('b-count'), 'txt', inputOn ? S.my.moves.length + '/' + n : '', (v) => { $('b-count').textContent = v; });
    setP($('b-in-label'), 'txt', inputOn ? 'Tu turno' : 'Ingresando…', (v) => { $('b-in-label').textContent = v; });
    const left = clamp((L.tEnd - t) / cur.inputDur, 0, 1);
    $('b-fill').style.width = (left * 100).toFixed(1) + '%';
    $('b-fill').style.background = left < 0.3 ? '#ff6b6b' : '#ffd43b';
  }
  if (mode === 'over') {
    const w = typeof g.winner === 'number' ? g.winner : -1;
    const txt = w === me && me >= 0 ? '¡Ganaste!' : (w >= 0 ? 'Ganó ' + g.seats[w].name : 'Nadie sobrevivió');
    setP($('b-over-text'), 'txt', txt, (v) => { $('b-over-text').textContent = v; });
    setP($('b-back'), 'host', host, (v) => { $('b-back').style.display = v ? '' : 'none'; });
    setP($('b-over-wait'), 'txt', host ? '' : 'Esperando a ' + hostName(r) + '…', (v) => { $('b-over-wait').textContent = v; });
  }

  // teacher
  setP($('teacher-img'), 'src', SPR[tPose], (v) => { $('teacher-img').src = v; });
  setP($('teacher'), 'tf', 'translate(' + tOff[0] * 16 + 'px,' + tOff[1] * 16 + 'px)', (v) => { $('teacher').style.transform = v; });

  // students
  seats.forEach((s, i) => {
    const mv = $('mv' + i), im = $('im' + i), cell = $('cell' + i), lv = $('lv' + i);
    if (!mv) return;
    setP(im, 'src', SPR[s.pose] || SPR.idle, (v) => { im.src = v; });
    setP(mv, 'tf', 'translate(' + s.off[0] * 14 + 'px,' + s.off[1] * 14 + 'px) scale(' + (s.squash ? '1.18,0.68' : '1,1') + ')', (v) => { mv.style.transform = v; });
    setP(mv, 'flt', s.dark ? 'brightness(0.3)' : 'none', (v) => { mv.style.filter = v; });
    setP(cell, 'op', s.pose === 'out' ? '0.55' : '1', (v) => { cell.style.opacity = v; });
    setP(lv, 'n', s.lives, (v) => { [...lv.children].forEach((c, j) => c.classList.toggle('on', j < v)); lv.setAttribute('aria-label', v + ' de 5 vidas'); });
  });

  // keys
  setP($('keys'), 'on', inputOn, (v) => { [...$('keys').children].forEach((b) => { b.disabled = !v; }); });
}

function press(k) {
  const r = S.room, g = r && r.game;
  if (!g || !g.cur || g.status !== 'playing') return;
  const cur = g.cur, L = tl(cur), t = now(), me = g.seats.findIndex((s) => s.uid === S.uid);
  if (me < 0 || cur.lives[me] <= 0 || t < L.tInput || t >= L.tEnd) return;
  if (S.my.round !== cur.round) S.my = { round: cur.round, moves: [] };
  if (k === 'back') S.my.moves.pop();
  else if (S.my.moves.length < L.n) S.my.moves.push(k);
  else return;
  fb.set(R('rooms/' + S.code + '/inputs/' + S.uid), { round: cur.round, moves: S.my.moves.join(',') }).catch((e) => console.error(e));
}

// ---------- Layout ----------
function fit() {
  const H = window.innerHeight, W = Math.min(window.innerWidth, 440);
  const fixed = 20 + 44 + 8 + 16 + 88 + 8 + 8 + 2 * 34 + 12 + 8 + 160;
  const rest = H - fixed;
  const th = clamp(rest * 0.3, 60, 130);
  const cellW = (W - 24 - 16 - 4) / 2 - 28;
  const sh = clamp(Math.min((rest - th) / 2, cellW / 0.948), 52, 150);
  document.documentElement.style.setProperty('--th', Math.round(th) + 'px');
  document.documentElement.style.setProperty('--sh', Math.round(sh) + 'px');
}
window.addEventListener('resize', fit);

// ---------- Loop ----------
function loop() {
  const t = now();
  try {
    if (S.inRoom && S.room) {
      hostTick(t);
      if (view === 'game') renderGame(t);
    }
  } catch (e) { console.error(e); }
  requestAnimationFrame(loop);
}

// ---------- Events ----------
$('name-home').value = S.name; $('name-inv').value = S.name;
$('create').addEventListener('click', createRoom);
$('toggle-code').addEventListener('click', () => { $('code-row').classList.toggle('hidden'); if (!$('code-row').classList.contains('hidden')) $('code-in').focus(); });
$('code-in').addEventListener('input', () => { $('code-in').value = $('code-in').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });
$('join-code').addEventListener('click', () => {
  const c = $('code-in').value;
  if (c.length !== 4) { $('home-msg').textContent = 'El código tiene 4 letras o números'; return; }
  joinRoom(c, 'home-msg', 'name-home');
});
$('code-in').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join-code').click(); });
$('name-home').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('create').click(); });
$('join-inv').addEventListener('click', () => joinRoom($('inv-code').textContent, 'inv-msg', 'name-inv'));
$('name-inv').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join-inv').click(); });
$('inv-home').addEventListener('click', () => { try { history.replaceState(null, '', location.pathname); } catch (e) {} show('home'); });
$('leave').addEventListener('click', leaveRoom);
$('start').addEventListener('click', startGame);
$('copy').addEventListener('click', async () => {
  const url = linkFor(S.code);
  try { await navigator.clipboard.writeText(url); $('lobby-msg').textContent = '¡Link copiado!'; }
  catch (e) { $('lobby-msg').textContent = 'Copia este link: ' + url; }
});
$('share').addEventListener('click', async () => {
  const url = linkFor(S.code);
  if (navigator.share) { try { await navigator.share({ title: 'Chow Chow Dice', text: 'Únete a mi sala de Chow Chow Dice: ' + S.code, url }); } catch (e) {} return; }
  $('copy').click();
});
$('seats').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-pc]');
  if (!b || !S.room || S.room.host !== S.uid) return;
  fb.set(R('rooms/' + S.code + '/pcs/' + b.dataset.pc), b.dataset.diff).catch((err) => console.error(err));
});
$('keys').addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b && !b.disabled) press(b.dataset.k); });
$('music').addEventListener('click', () => { S.muted = !S.muted; store.set('ccd-muted', S.muted ? '1' : '0'); sfx.unlock(); });
$('b-back').addEventListener('click', () => {
  if (!S.room || S.room.host !== S.uid) return;
  fb.set(R('rooms/' + S.code + '/game'), null).catch((e) => console.error(e));
});

// ---------- Boot ----------
async function boot() {
  try {
    await new Promise((resolve, reject) => {
      let done = false;
      fb.onAuthStateChanged(auth, (u) => { if (u && !done) { done = true; S.uid = u.uid; resolve(); } });
      fb.signInAnonymously(auth).catch(reject);
    });
  } catch (e) {
    console.error(e);
    $('loading-msg').textContent = 'No se pudo conectar. Revisa tu internet y recarga la página.';
    return;
  }
  watchConnection();
  requestAnimationFrame(loop);
  const code = (new URLSearchParams(location.search).get('sala') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (!code) { show('home'); return; }
  try {
    const snap = await fb.get(R('rooms/' + code));
    if (!snap.exists()) { leaveLocal('La sala ' + code + ' no existe o ya se cerró'); return; }
    const r = snap.val();
    const seated = r.game && r.game.seats && r.game.seats.some((s) => s.uid === S.uid);
    if ((r.players && r.players[S.uid]) || seated || r.host === S.uid) {
      if (!S.name) S.name = (r.players && r.players[S.uid] && r.players[S.uid].name) || (seated && r.game.seats.find((s) => s.uid === S.uid).name) || 'Jugador';
      await fb.set(R('rooms/' + code + '/players/' + S.uid), { name: S.name, joinedAt: (r.players && r.players[S.uid] && r.players[S.uid].joinedAt) || fb.serverTimestamp() });
      enterRoom(code);
      return;
    }
    $('inv-title').textContent = 'Sala de ' + hostName(r);
    $('inv-code').textContent = code;
    $('inv-msg').textContent = '';
    show('invite');
  } catch (e) {
    console.error(e);
    leaveLocal('No se pudo abrir la sala ' + code);
  }
}
boot();
