// main.js — The Ice Remembers Every Scar.
//
// A curling game built on one mechanic: the sheet keeps every groove a
// stone carves, and later stones ride, fight, or settle into those scars.
// Sweeping melts the surface and erases them. Everything else — 24 sheets,
// 12 rival teams, a season ladder, 60 challenge ends, practice ice — is
// built around reading and rewriting that memory.
//
// Controls: mouse aims, wheel / arrows set power, A/D spin, SPACE or click
// delivers, hold mouse / W to sweep, SHIFT fast-forwards, C house view,
// M mute, ESC back.

import { VENUES, TEAMS, CHALLENGES, STONE_TYPES, CONDITIONS } from './data.js';
import {
  SHEET, STONE_R, ScarField, makeStone, stepStones, stoneSpeed,
  scoreEnd, distToButton, predictPath,
} from './physics.js';
import { planShot } from './ai.js';
import { Renderer, TEAM_COLORS } from './render.js';
import { SoundEngine } from './audio.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const $status = document.getElementById('status');
const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const sound = new SoundEngine();

function say(text) {
  if ($status) $status.textContent = text;
}

function darken(hex, f = 0.55) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f);
  const g = Math.round(((n >> 8) & 255) * f);
  const b = Math.round((n & 255) * f);
  return `rgb(${r},${g},${b})`;
}

// Seeded RNG for shot scenes / season simulation (seed from URL).
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed') || 1234567);
function rng() {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------
// Persistent progress: season ladder + completed challenges + mute.
// ---------------------------------------------------------------------------
const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(`scarIce.${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`scarIce.${key}`, JSON.stringify(value)); } catch { /* private mode */ }
  },
};
sound.setMuted(store.get('muted', false));

// ---------------------------------------------------------------------------
// Game state (single object the renderer reads).
// ---------------------------------------------------------------------------
const G = {
  screen: 'title',
  mode: 'match', // match | season | challenge | practice
  time: 0,
  venue: VENUES[0],
  condition: CONDITIONS[0],
  rival: TEAMS[3],
  stoneType: STONE_TYPES[0],
  teamColors: [TEAM_COLORS[0], { main: TEAMS[3].color, dark: darken(TEAMS[3].color) }],
  stones: [],
  scars: new ScarField(),
  camera: { x: 24, scale: 30 },
  cameraGoal: { x: 24, scale: 30 },
  aim: { active: false, angle: 0, power: 6.3, spin: 0.55, drawPower: 6.3, predicted: null, call: 'FREE AIM', forecast: null },
  brush: { x: 0, z: 0, active: false, visible: false, team: 0, trail: [] },
  annotations: [], // mechanism callouts on posed/title scenes only
  endScores: [], // [{you, them}] per finished end, for the scoreboard
  muted: sound.muted,
  calledShot: null, // {call, targetId, rivalBefore} graded on settle
  particles: [],
  floaters: [],
  banner: null,
  menu: { items: [], index: 0, kind: 'title', title: '', subtitle: '', footer: '', cols: 4, cardH: 118 },
  hud: {
    modeLabel: 'MATCH', endLabel: '', score: [0, 0], hammer: 0,
    stonesLeft: [8, 8], message: '', subMessage: '', rivalName: '',
  },
  controlsHint: '',
  countingStone: null,
  titleStats: `${VENUES.length} sheets · ${TEAMS.length} rival teams · ${CHALLENGES.length} challenge ends · ${STONE_TYPES.length} stone types · ${CONDITIONS.length} ice conditions`,
  season: { subtitle: '', rows: [], footer: '' },
  // Match bookkeeping
  phase: 'aim',
  end: 1,
  endsTotal: 8,
  hammer: 0,
  thrown: [0, 0],
  turn: 0,
  activeStone: null,
  aiTimer: 0,
  aiPlan: null,
  guardsBefore: [],
  challenge: null,
  challengeThrowsLeft: 0,
  practiceThrows: 0,
  houseView: false,
  pendingPick: {},
  frozen: false, // screenshot scenes
};

const keys = new Set();
const mouse = { x: 0, y: 0, down: false };

function drawPower() {
  return Math.sqrt(2 * G.venue.friction * G.condition.frictionMul * (SHEET.houseX - SHEET.hackX));
}

function setMessage(message, subMessage = '') {
  G.hud.message = message;
  G.hud.subMessage = subMessage;
  if (message) say(subMessage ? `${message}. ${subMessage}` : message);
}

function floater(x, z, text, color) {
  G.floaters.push({ x, z, text, color, life: 2.2, maxLife: 2.2 });
}

function burst(x, z, n, color, speed = 1.4) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const v = (0.3 + rng() * 0.7) * speed;
    G.particles.push({
      x, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v,
      life: 0.45 + rng() * 0.5, maxLife: 0.95,
      size: 1.5 + rng() * 2.6, color,
    });
  }
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------
const TITLE_ITEMS = [
  { label: 'QUICK MATCH', sub: 'pick a sheet, a rival, a stone — 8 ends', action: 'quick' },
  { label: 'SEASON LADDER', sub: `12 teams, one table, scars all winter`, action: 'season' },
  { label: 'CHALLENGE ENDS', sub: `${CHALLENGES.length} preset ends on pre-scarred ice`, action: 'challenges' },
  { label: 'PRACTICE ICE', sub: 'free throws — carve it, read it, resurface it', action: 'practice' },
  { label: 'HOW TO PLAY', sub: 'aim, spin, sweep, and read the scars', action: 'help' },
];

function showTitle() {
  G.screen = 'title';
  G.banner = null;
  G.menu = { items: TITLE_ITEMS, index: 0, kind: 'title' };
  poseTitleScene();
}

function menuCardVenue(v, i) {
  return {
    label: `${i + 1}. ${v.name}`,
    swatch: v.palette.deep,
    badge: v.scar >= 1.5 ? 'DEEP SCARS' : v.friction <= 0.47 ? 'SLICK' : v.curl >= 1.35 ? 'CURLY' : '',
    lines: [
      v.place,
      `friction ${v.friction.toFixed(2)} · curl ×${v.curl.toFixed(2)} · scar ×${v.scar.toFixed(2)} · ${v.tempC}°C`,
      v.blurb,
    ],
  };
}

function showSheetMenu(next) {
  G.screen = 'menu';
  G.menu = {
    kind: 'sheets', next, index: 0, cols: 4, cardH: 122,
    title: 'CHOOSE YOUR SHEET',
    subtitle: 'Friction, curl and scar depth change how the ice remembers.',
    footer: 'Arrows choose · ENTER select · ESC back',
    items: VENUES.map(menuCardVenue),
  };
}

function showTeamMenu() {
  G.screen = 'menu';
  G.menu = {
    kind: 'teams', index: 0, cols: 4, cardH: 122,
    title: 'CHOOSE YOUR RIVAL',
    subtitle: 'Scar sense is how well their skip reads the grooves you leave.',
    footer: 'Arrows choose · ENTER select · ESC back',
    items: TEAMS.map((t) => ({
      label: t.name,
      swatch: t.color,
      badge: `★ ${Math.round(t.skill * 100)}`,
      lines: [
        `Skip ${t.skip} · ${t.style}`,
        `skill ${Math.round(t.skill * 100)} · scar sense ${Math.round(t.scarSense * 100)}%`,
        t.blurb,
      ],
    })),
  };
}

function showStoneMenu() {
  G.screen = 'menu';
  G.menu = {
    kind: 'stones', index: 0, cols: 3, cardH: 122,
    title: 'CHOOSE YOUR STONES',
    subtitle: 'Heavy stones plough deeper scars. Grippy stones curl harder.',
    footer: 'Arrows choose · ENTER start match · ESC back',
    items: STONE_TYPES.map((s) => ({
      label: s.name,
      swatch: s.color,
      badge: '',
      lines: [
        `mass ×${s.mass.toFixed(2)} · grip ×${s.grip.toFixed(2)} · carve ×${s.carve.toFixed(2)}`,
        s.blurb,
      ],
    })),
  };
}

function showChallengeMenu() {
  const done = new Set(store.get('challengesDone', []));
  G.screen = 'menu';
  G.menu = {
    kind: 'challenges', index: 0, cols: 6, cardH: 86,
    title: 'CHALLENGE ENDS',
    subtitle: `${done.size} of ${CHALLENGES.length} solved — every end starts on ice someone else scarred.`,
    footer: 'Arrows choose · ENTER play · ESC back',
    items: CHALLENGES.map((c, i) => ({
      label: `${i + 1}. ${c.name}`,
      badge: done.has(c.id) ? '✓' : '',
      lines: [c.goal.text, `${c.throws} stone${c.throws > 1 ? 's' : ''} · ${VENUES[c.venue].name}`],
      preview: `${c.throws} stone${c.throws > 1 ? 's' : ''} · ${VENUES[c.venue].name} — ${c.hint}`,
    })),
  };
}

// ---------------------------------------------------------------------------
// Season ladder
// ---------------------------------------------------------------------------
function seasonState() {
  return store.get('season', null) || {
    round: 0, // next fixture index vs TEAMS in order
    you: { points: 0, wins: 0, losses: 0, draws: 0 },
    table: TEAMS.map(() => ({ points: 0, wins: 0, losses: 0, draws: 0 })),
  };
}

function showSeason() {
  const s = seasonState();
  const rows = [
    { name: 'You', you: true, color: TEAM_COLORS[0].main, points: s.you.points, record: `${s.you.wins}W ${s.you.draws}D ${s.you.losses}L` },
    ...TEAMS.map((t, i) => ({
      name: t.name, color: t.color, points: s.table[i].points,
      record: `${s.table[i].wins}W ${s.table[i].draws}D ${s.table[i].losses}L`,
    })),
  ].sort((a, b) => b.points - a.points);
  G.screen = 'season';
  G.season = {
    subtitle: s.round >= TEAMS.length
      ? 'Season complete — ENTER starts a new winter, R resets the table.'
      : `Round ${s.round + 1} of ${TEAMS.length}: you vs ${TEAMS[s.round].name} at ${VENUES[(s.round * 2) % VENUES.length].name} (6 ends).`,
    rows,
    footer: 'ENTER play next fixture · R reset season · ESC back',
  };
}

function recordSeasonResult(score) {
  const s = seasonState();
  const i = s.round;
  if (i >= TEAMS.length) return;
  const youWin = score[0] > score[1];
  const draw = score[0] === score[1];
  if (youWin) { s.you.wins++; s.you.points += 3; s.table[i].losses++; }
  else if (draw) { s.you.draws++; s.you.points += 1; s.table[i].draws++; s.table[i].points += 1; }
  else { s.you.losses++; s.table[i].wins++; s.table[i].points += 3; }
  // The rest of the league plays its round too (skill-weighted coin flips).
  for (let j = 0; j < TEAMS.length; j++) {
    if (j === i) continue;
    const p = 0.32 + TEAMS[j].skill * 0.36;
    const r = rng();
    if (r < p) { s.table[j].wins++; s.table[j].points += 3; }
    else if (r < p + 0.14) { s.table[j].draws++; s.table[j].points += 1; }
    else s.table[j].losses++;
  }
  s.round++;
  store.set('season', s);
}

// ---------------------------------------------------------------------------
// Match / challenge / practice setup
// ---------------------------------------------------------------------------
function setVenue(venue, condition) {
  G.venue = venue;
  G.condition = condition || CONDITIONS[Math.floor(rng() * CONDITIONS.length)];
  G.aim.drawPower = drawPower();
  G.aim.power = G.aim.drawPower;
}

function setRival(team) {
  G.rival = team;
  G.teamColors[1] = { main: team.color, dark: darken(team.color) };
  G.hud.rivalName = team.name.split(' ').slice(-1)[0].toUpperCase();
}

function startMatch({ mode, venue, rival, stoneType, endsTotal, condition }) {
  G.mode = mode;
  G.screen = 'match';
  G.banner = null;
  G.annotations = [];
  G.endScores = [];
  G.calledShot = null;
  G.aim.call = 'FREE AIM';
  setVenue(venue, condition);
  setRival(rival);
  G.stoneType = stoneType || STONE_TYPES[0];
  G.scars.clear();
  G.end = 1;
  G.endsTotal = endsTotal;
  G.hud.score = [0, 0];
  G.hammer = 1; // rival holds first hammer, so the player throws first
  G.hud.modeLabel = mode === 'season' ? 'SEASON' : 'QUICK MATCH';
  G.controlsHint = '1-4 shot call · mouse aim · wheel power · A/D spin · SPACE deliver · hold mouse/W sweep · C house · ESC quit';
  beginEnd();
  setMessage(
    `End 1 — ${G.hammer === 0 ? 'you hold the hammer 🔨' : `${rival.name} hold the hammer 🔨`}`,
    `${venue.name}: ${venue.blurb}`,
  );
}

function beginEnd() {
  G.stones = [];
  G.thrown = [0, 0];
  G.turn = 1 - G.hammer; // non-hammer throws first
  G.activeStone = null;
  G.countingStone = null;
  updateHud();
  nextTurn();
}

function updateHud() {
  G.hud.hammer = G.hammer;
  G.hud.stonesLeft = [8 - G.thrown[0], 8 - G.thrown[1]];
  if (G.mode === 'challenge' && G.challenge) {
    G.hud.endLabel = `CHALLENGE ${CHALLENGES.indexOf(G.challenge) + 1}/${CHALLENGES.length}`;
    G.hud.stonesLeft = [G.challengeThrowsLeft, 0];
  } else if (G.mode === 'practice') {
    G.hud.endLabel = `PRACTICE · ${G.practiceThrows} THROWS`;
    G.hud.stonesLeft = [8, 8];
  } else {
    G.hud.endLabel = `END ${G.end} OF ${G.endsTotal}${G.end > G.endsTotal ? ' · EXTRA END' : ''}`;
  }
  const scored = scoreEnd(G.stones);
  G.countingStone = scored.counting[0] || null;
}

function nextTurn() {
  updateHud();
  G.brush.visible = false;
  G.brush.active = false;
  if (G.mode === 'practice' || G.mode === 'challenge') {
    G.phase = 'aim';
    G.aim.active = true;
    refreshPrediction();
    aimCamera();
    return;
  }
  if (G.thrown[0] >= 8 && G.thrown[1] >= 8) return finishEnd();
  if (G.turn === 0) {
    G.phase = 'aim';
    G.aim.active = true;
    refreshPrediction();
    aimCamera();
    const left = 8 - G.thrown[0];
    setMessage(
      left === 1 ? (G.hammer === 0 ? 'Last stone — the hammer is yours' : 'Your last stone') : 'Your throw',
      scarHint(),
    );
  } else {
    G.phase = 'aiThink';
    G.aim.active = false;
    G.aiTimer = 1.0;
    G.aiPlan = planShot({
      stones: G.stones, team: 1, venue: G.venue,
      skill: G.rival.skill, style: G.rival.style, scarSense: G.rival.scarSense,
      stonesLeft: 8 - G.thrown[1], oppStonesLeft: 8 - G.thrown[0],
      hammer: G.hammer === 1, scoreDiff: G.hud.score[1] - G.hud.score[0],
      end: G.end, endsTotal: G.endsTotal,
      scarAt: (x, z) => G.scars.sample(x, z),
    }, rng);
    setMessage(`${G.rival.skip} is reading the ice…`, `${G.rival.name} · ${G.rival.style} · scar sense ${Math.round(G.rival.scarSense * 100)}%`);
    G.cameraGoal = { x: 33, scale: houseScale() };
  }
}

function scarHint() {
  const level = G.scars.houseScarLevel();
  if (level < 0.1) return 'Fresh ice. The grooves you carve now will steer the whole end.';
  if (level < 0.35) return 'Grooves are forming — the ghost path already bends with them.';
  if (level < 0.6) return 'Deep memory in the house. Ride a groove, or sweep one away.';
  return 'The sheet is a palimpsest. Every old line is still steering stones.';
}

function refreshPrediction() {
  G.aim.drawPower = drawPower();
  G.aim.predicted = predictPath(
    { angle: G.aim.angle, power: G.aim.power, spin: G.aim.spin },
    G.venue, G.condition, G.scars, G.stoneType,
  );
  G.aim.forecast = scarForecast(G.aim.predicted);
}

/** Read the predicted line against the groove field: how much of it runs
 *  in old scars, and whether it rides along them or fights across. */
function scarForecast(predicted) {
  if (!predicted || predicted.points.length < 2) return { label: 'CLEAN ICE', pct: 0 };
  let contact = 0;
  let alignedSum = 0;
  let counted = 0;
  const pts = predicted.points;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < SHEET.hogFarX - 6) continue; // grooves only matter late
    counted++;
    // A stone is ~0.29 m wide: sample across its running band, not just
    // the centre line, and take the deepest groove it would touch.
    let ice = G.scars.sample(p.x, p.z);
    for (const off of [-0.18, 0.18]) {
      const side = G.scars.sample(p.x, p.z + off);
      if (side.depth > ice.depth) ice = side;
    }
    if (ice.depth > 0.3) {
      contact++;
      const segX = p.x - pts[i - 1].x;
      const segZ = p.z - pts[i - 1].z;
      const len = Math.hypot(segX, segZ) || 1;
      alignedSum += Math.abs((segX / len) * ice.dx + (segZ / len) * ice.dz);
    }
  }
  const pct = counted ? Math.round((contact / counted) * 100) : 0;
  const restDepth = G.scars.sample(predicted.rest.x, predicted.rest.z).depth;
  let label = 'CLEAN ICE';
  if (pct >= 12) {
    const aligned = contact ? alignedSum / contact : 0;
    if (restDepth > 0.55 && aligned > 0.55) label = 'SETTLE';
    else label = aligned > 0.68 ? 'RIDE' : 'FIGHT';
  }
  return { label, pct };
}

const SHOT_CALLS = { 1: 'DRAW', 2: 'GUARD', 3: 'TAKEOUT', 4: 'FREEZE' };

/** Keys 1-4: call the shot — presets that really set angle/power/spin.
 *  Curl bends toward +z with positive spin, so aim off-line against it. */
function applyShotCall(n) {
  const call = SHOT_CALLS[n];
  if (!call) return;
  const aim = G.aim;
  const dp = drawPower();
  aim.call = call;
  G.calledShot = null; // armed on delivery, with pre-throw snapshot
  const aimAt = (tx, tz, power, spin) => {
    aim.spin = spin;
    // Compensate late curl: start the line on the opposite side.
    const curlOffset = spin * 0.55;
    aim.angle = clamp(Math.atan2(tz - curlOffset, tx - SHEET.hackX), -0.1, 0.1);
    aim.power = clamp(power, 3.4, dp * 1.5);
  };
  if (call === 'DRAW') {
    aimAt(SHEET.houseX, 0, dp * 0.995, 0.55);
  } else if (call === 'GUARD') {
    // Short of the house, offset to cover the centre line approach.
    const gx = SHEET.houseX - SHEET.houseR - 1.15;
    aimAt(gx, 0.45, dp * Math.sqrt((gx - SHEET.hackX) / (SHEET.houseX - SHEET.hackX)), 0.35);
  } else if (call === 'TAKEOUT') {
    const rivals = G.stones.filter((s) => s.alive && s.team === 1 && s.x > SHEET.hogFarX - 2);
    const target = rivals.length
      ? rivals.reduce((a, b) => (distToButton(a) < distToButton(b) ? a : b))
      : null;
    aimAt(target ? target.x : SHEET.houseX, target ? target.z : 0, dp * 1.32, 0.12);
    aim.callTargetId = target ? target.id : null;
  } else if (call === 'FREEZE') {
    const counting = G.countingStone;
    const tx = counting ? counting.x - 0.32 : SHEET.houseX;
    const tz = counting ? counting.z : 0;
    aimAt(tx, tz, dp * 0.99, 0.5);
    aim.callTargetId = counting ? counting.id : null;
  }
  refreshPrediction();
  sound.uiClick();
}

function houseScale() {
  return clamp(Math.min(renderer.w / 13.5, renderer.h / 7.6), 60, 132);
}
function aimCamera() {
  if (G.houseView) G.cameraGoal = { x: 36.4, scale: houseScale() };
  else G.cameraGoal = { x: 24.5, scale: clamp(renderer.w / 41, 25, 39) };
}

function snapshotGuards(thrower) {
  // Free-guard zone: opponent stones between far hog and tee, centre strip.
  return G.stones
    .filter((s) => s.alive && s.team !== thrower &&
      s.x > SHEET.hogFarX && s.x < SHEET.teeX && Math.abs(s.z) < 1.22 &&
      distToButton(s) > SHEET.houseR + STONE_R)
    .map((s) => ({ stone: s, x: s.x, z: s.z }));
}

function deliver(team, shot) {
  const stone = makeStone(team, SHEET.hackX, 0, team === 0 ? G.stoneType : null);
  stone.vx = Math.cos(shot.angle) * shot.power;
  stone.vz = Math.sin(shot.angle) * shot.power;
  stone.spin = shot.spin;
  stone.moving = true;
  stone.delivered = true;
  G.stones.push(stone);
  G.activeStone = stone;
  if (team === 0 && G.aim.call && G.aim.call !== 'FREE AIM') {
    G.calledShot = {
      call: G.aim.call,
      targetId: G.aim.callTargetId ?? null,
      rivalsBefore: G.stones
        .filter((s) => s.team === 1 && s.alive)
        .map((s) => ({ id: s.id, x: s.x, z: s.z })),
    };
  } else if (team === 0) {
    G.calledShot = null;
  }
  G.guardsBefore = snapshotGuards(team);
  G.phase = 'sliding';
  G.aim.active = false;
  G.brush.team = team;
  G.brush.trail = [];
  sound.unlock();
  sound.release();
  burst(SHEET.hackX, 0, 10, 'rgba(220,240,255,0.9)', 0.9);
  if (G.mode === 'practice') G.practiceThrows++;
  if (G.mode === 'challenge') G.challengeThrowsLeft--;
  else G.thrown[team]++;
  updateHud();
  return stone;
}

function startChallenge(challenge) {
  G.mode = 'challenge';
  G.screen = 'match';
  G.banner = null;
  G.annotations = [];
  G.calledShot = null;
  G.aim.call = 'FREE AIM';
  G.challenge = challenge;
  setVenue(VENUES[challenge.venue], CONDITIONS[0]);
  setRival(TEAMS[Math.min(TEAMS.length - 1, Math.floor(CHALLENGES.indexOf(challenge) / 5))]);
  G.stoneType = STONE_TYPES[0];
  G.scars.clear();
  for (const scar of challenge.scars || []) {
    G.scars.carveLine(scar.x1, scar.z1, scar.x2, scar.z2, scar.depth);
  }
  G.stones = (challenge.stones || []).map((s) => {
    const stone = makeStone(s.team, s.x, s.z, null);
    stone.delivered = true;
    return stone;
  });
  G.challengeThrowsLeft = challenge.throws;
  G.hammer = 0;
  G.hud.score = [0, 0];
  G.hud.modeLabel = 'CHALLENGE';
  G.controlsHint = 'Mouse aim · wheel power · A/D spin · SPACE deliver · hold mouse/W sweep · R retry · ESC challenges';
  setMessage(`${challenge.name} — ${challenge.goal.text}`, challenge.hint);
  updateHud();
  nextTurn();
}

function startPractice(venue) {
  G.mode = 'practice';
  G.screen = 'match';
  G.banner = null;
  G.annotations = [];
  G.calledShot = null;
  G.aim.call = 'FREE AIM';
  setVenue(venue, CONDITIONS[0]);
  setRival(TEAMS[0]);
  G.stoneType = STONE_TYPES[0];
  G.scars.clear();
  G.stones = [];
  G.practiceThrows = 0;
  G.hammer = 0;
  G.hud.score = [0, 0];
  G.hud.modeLabel = 'PRACTICE ICE';
  G.controlsHint = 'SPACE deliver · hold mouse/W sweep · R clear stones · X resurface ice (erase scars) · ESC menu';
  setMessage('Practice ice — carve it, then read what you carved',
    'Throw the same line twice: the second stone rides the first one’s groove.');
  updateHud();
  nextTurn();
}

// ---------------------------------------------------------------------------
// Sliding, rules, scoring
// ---------------------------------------------------------------------------
function anyMoving() {
  return G.stones.some((s) => s.alive && s.moving);
}

function updateSliding(dt) {
  const active = G.activeStone;
  // Time scale: rival stones and fast-forward run quicker; physics substeps
  // inside stepStones keep it stable.
  let scale = 1;
  if (active && active.team === 1) scale = 2.1;
  if (keys.has('shift')) scale = Math.max(scale, 3.2);
  const simDt = dt * scale;

  // Brush: player sweeps own stone with mouse/W; rival auto-sweeps when
  // their stone looks short, quality by skill.
  const brush = G.brush;
  brush.active = false;
  if (active && active.moving) {
    const ahead = {
      x: active.x + (active.vx / (stoneSpeed(active) || 1)) * 0.45,
      z: active.z + (active.vz / (stoneSpeed(active) || 1)) * 0.45,
    };
    if (active.team === 0 && (mouse.down || keys.has('w'))) {
      const world = renderer.worldFromScreen(G, mouse.x, mouse.y);
      brush.x = keys.has('w') && !mouse.down ? ahead.x : world.x;
      brush.z = keys.has('w') && !mouse.down ? ahead.z : world.z;
      brush.active = Math.hypot(brush.x - ahead.x, brush.z - ahead.z) < 1.15;
      brush.visible = true;
    } else if (active.team === 1) {
      // Rival sweepers work visibly: brush sways side to side ahead of
      // the stone, and they jump on it when it looks short OR when a
      // deep groove ahead would steer it away (sweeping erases scars).
      brush.x = ahead.x;
      brush.z = ahead.z + Math.sin(G.time * 9) * 0.22;
      brush.visible = true;
      const restX = active.x + (stoneSpeed(active) ** 2) / (2 * G.venue.friction);
      const grooveAhead = G.scars.sample(ahead.x + 0.6, ahead.z).depth > 0.5
        || G.scars.sample(ahead.x + 1.4, ahead.z).depth > 0.6;
      brush.active = (restX < SHEET.houseX - 0.4 || grooveAhead)
        && rng() < G.rival.skill + 0.35;
    }
    if (brush.active) {
      G.scars.melt(brush.x, brush.z, 0.42, simDt * 0.3);
      brush.trail.push({ x: brush.x, z: brush.z });
      if (brush.trail.length > 26) brush.trail.shift();
      if (rng() < 0.55) burst(brush.x, brush.z, 2, 'rgba(200,235,255,0.95)', 0.8);
      sound.sweepSwish(0.5);
    }
  }

  const events = stepStones(G.stones, simDt, {
    venue: G.venue, condition: G.condition, scars: G.scars,
    sweep: brush.active ? brush : null,
  });
  for (const ev of events) {
    sound.clack(ev.strength);
    burst(ev.x, ev.z, Math.round(4 + ev.strength * 10), 'rgba(230,245,255,0.95)', 1.2);
    if (ev.strength > 0.45) floater(ev.x, ev.z, 'CLACK!', '#ffe9b0');
  }

  // Stones that leave the sheet are gone (sides / back line).
  for (const s of G.stones) {
    if (!s.alive) continue;
    if (Math.abs(s.z) > SHEET.halfWidth + STONE_R || s.x > SHEET.backX + STONE_R) {
      s.alive = false;
      s.moving = false;
      floater(clamp(s.x, 4, 42), clamp(s.z, -2.4, 2.4), 'OUT', '#ff9a9a');
      sound.thud(0.5);
    }
  }

  // Camera follows the action; house view as it arrives.
  if (active && active.alive) {
    const near = clamp((active.x - 26) / 10, 0, 1);
    G.cameraGoal = {
      x: lerp(clamp(active.x + 3.5, 12, 36.5), 36.4, near),
      scale: lerp(clamp(renderer.w / 30, 34, 52), houseScale(), near),
    };
  }
  const speed = active && active.moving ? stoneSpeed(active) : 0;
  sound.slide(speed, brush.active);

  if (!anyMoving()) settleThrow();
}

/** Grade a called shot (keys 1-4) once the player's stone settles. */
function gradeCalledShot(stone) {
  const called = G.calledShot;
  G.calledShot = null;
  if (!called || !stone || stone.team !== 0) return;
  let made = false;
  if (called.call === 'DRAW') {
    made = stone.alive && distToButton(stone) <= SHEET.houseR + STONE_R;
  } else if (called.call === 'GUARD') {
    made = stone.alive && stone.x > SHEET.hogFarX && stone.x < SHEET.teeX
      && distToButton(stone) > SHEET.houseR && Math.abs(stone.z) < 1.3;
  } else if (called.call === 'TAKEOUT') {
    made = called.rivalsBefore.some((before) => {
      const now = G.stones.find((s) => s.id === before.id);
      return !now || !now.alive
        || Math.hypot(now.x - before.x, now.z - before.z) > 0.3
        || distToButton(now) > SHEET.houseR + STONE_R && distToButton({ x: before.x, z: before.z }) <= SHEET.houseR + STONE_R;
    }) || stone.touchedStone;
  } else if (called.call === 'FREEZE') {
    const target = G.stones.find((s) => s.id === called.targetId);
    made = stone.alive && (target
      ? Math.hypot(stone.x - target.x, stone.z - target.z) < 0.85
      : distToButton(stone) <= SHEET.houseR + STONE_R);
  }
  const fx = clamp(stone.x, 6, 41);
  const fz = clamp(stone.z, -2.3, 2.3);
  if (made) {
    floater(fx, fz, `Called it — ${called.call} ✓`, '#ffc440');
    sound.scoreChime(2);
  } else {
    floater(fx, fz, `Off call — ${called.call}`, '#ff9a9a');
  }
}

function settleThrow() {
  const stone = G.activeStone;
  G.brush.visible = false;
  G.brush.active = false;
  sound.slide(0, false);
  G.cameraGoal = { x: 36.4, scale: houseScale() };

  if (stone && stone.alive) {
    // Hog-line rule: must fully cross the far hog unless it hit a stone.
    if (!stone.touchedStone && stone.x - STONE_R < SHEET.hogFarX) {
      stone.alive = false;
      floater(stone.x, stone.z, 'HOGGED — removed', '#ff9a9a');
      sound.thud(0.7);
      setMessage('Hogged! Short of the far hog line — stone removed.',
        'More power, or sweep it over the line next time.');
    }
  }
  // Free-guard zone: protected opponent guards in the first five stones.
  const totalThrown = G.thrown[0] + G.thrown[1];
  if (G.mode !== 'challenge' && G.mode !== 'practice' && totalThrown <= 5 && stone) {
    const removed = G.guardsBefore.filter((g) => !g.stone.alive);
    if (removed.length) {
      for (const g of removed) {
        g.stone.alive = true;
        g.stone.x = g.x;
        g.stone.z = g.z;
        g.stone.vx = 0; g.stone.vz = 0; g.stone.moving = false;
      }
      stone.alive = false;
      floater(SHEET.houseX - 3, 0, 'FREE GUARD — restored', '#ffc440');
      setMessage('Free guard zone! The guard is restored and your stone is removed.',
        'Guards between hog and tee are protected for the first five stones.');
    }
  }

  updateHud();
  const scored = scoreEnd(G.stones);
  if (scored.team !== null && stone && stone.alive) {
    const d = distToButton(scored.counting[0]);
    if (d < 0.22) {
      floater(SHEET.houseX, 0, 'ON THE BUTTON!', '#ffc440');
      sound.crowdOoh();
    }
  }

  gradeCalledShot(stone);

  if (G.mode === 'practice') {
    const mine = G.stones.filter((s) => s.alive && s.team === 0);
    const best = mine.length ? Math.min(...mine.map(distToButton)) : null;
    setMessage(
      best === null ? 'Practice ice' : `Closest stone: ${best.toFixed(2)} m from the button`,
      `Ice memory in the house: ${Math.round(G.scars.houseScarLevel() * 100)}% — X resurfaces, R clears stones.`,
    );
    G.activeStone = null;
    nextTurn();
    return;
  }
  if (G.mode === 'challenge') return settleChallenge();

  G.activeStone = null;
  G.turn = 1 - G.turn;
  // Brief pause on the house so the result reads, then next throw.
  G.phase = 'pause';
  G.aiTimer = 1.15;
}

function finishEnd() {
  const scored = scoreEnd(G.stones);
  const endNo = G.end;
  let title;
  const lines = [];
  if (scored.team === null) {
    title = `END ${endNo} — BLANK`;
    lines.push('No stones in the house. The hammer stays where it is.');
    sound.blankTone();
  } else {
    G.hud.score[scored.team] += scored.points;
    title = scored.team === 0
      ? `END ${endNo} — YOU SCORE ${scored.points}`
      : `END ${endNo} — ${G.rival.name.toUpperCase()} SCORE ${scored.points}`;
    lines.push(scored.points >= 3 ? 'A crooked number! The house was yours.'
      : scored.points === 2 ? 'Two points, well read.'
      : 'One point, hard earned.');
    if (scored.team === 0) sound.scoreChime(scored.points);
    G.hammer = 1 - scored.team; // scorer gives up the hammer
  }
  G.endScores[endNo - 1] = scored.team === null
    ? { you: 0, them: 0 }
    : { you: scored.team === 0 ? scored.points : 0, them: scored.team === 1 ? scored.points : 0 };
  lines.push(`Score: You ${G.hud.score[0]} — ${G.hud.score[1]} ${G.rival.name}`);
  lines.push(`The scars stay: house ice memory is now ${Math.round(G.scars.houseScarLevel() * 100)}%.`);
  updateHud();

  const lastEnd = G.end >= G.endsTotal;
  if (lastEnd && G.hud.score[0] !== G.hud.score[1]) return finishMatch();
  if (lastEnd) lines.push('Tied — extra end, hammer to whoever held it.');
  G.banner = { title, lines, prompt: 'ENTER / click — next end' };
  G.phase = 'endBreak';
  G.aim.active = false;
  G.cameraGoal = { x: 36.4, scale: houseScale() };
}

function finishMatch() {
  const [you, them] = G.hud.score;
  const won = you > them;
  if (G.mode === 'season') recordSeasonResult(G.hud.score);
  if (won) sound.winFanfare(); else sound.loseTone();
  G.banner = {
    title: won ? '🏆 YOU WIN THE MATCH' : `${G.rival.name.toUpperCase()} WIN`,
    lines: [
      `Final: You ${you} — ${them} ${G.rival.name} over ${G.end} ends`,
      won ? 'You read the scars better than they wrote them.'
        : 'Their skip read your grooves. Sweep earlier, carve sneakier.',
      `House ice memory at the end: ${Math.round(G.scars.houseScarLevel() * 100)}% scarred.`,
    ],
    prompt: G.mode === 'season' ? 'ENTER — season ladder' : 'ENTER — title screen',
  };
  G.phase = 'matchOver';
  G.aim.active = false;
  say(G.banner.title);
}

function challengeGoalMet() {
  const goal = G.challenge.goal;
  const mine = G.stones.filter((s) => s.alive && s.team === 0);
  switch (goal.type) {
    case 'score': {
      const scored = scoreEnd(G.stones);
      return scored.team === 0 && scored.points >= goal.need;
    }
    case 'button':
      return mine.length > 0 && Math.min(...mine.map(distToButton)) <= goal.need;
    case 'remove':
      return G.stones.filter((s) => s.team === 1 && s.alive).length === 0;
    case 'guard':
      return mine.some((s) => s.x > SHEET.hogFarX && s.x < SHEET.teeX && Math.abs(s.z) < 1.22);
    case 'count':
      return mine.filter((s) => distToButton(s) <= SHEET.houseR + STONE_R).length >= goal.need;
    default:
      return false;
  }
}

function settleChallenge() {
  G.activeStone = null;
  updateHud();
  if (challengeGoalMet()) {
    const done = new Set(store.get('challengesDone', []));
    done.add(G.challenge.id);
    store.set('challengesDone', [...done]);
    sound.scoreChime(3);
    sound.crowdOoh();
    const idx = CHALLENGES.indexOf(G.challenge);
    G.banner = {
      title: '✓ CHALLENGE SOLVED',
      lines: [
        `${G.challenge.name} — ${G.challenge.goal.text}`,
        `${done.size} of ${CHALLENGES.length} challenge ends solved.`,
      ],
      prompt: idx + 1 < CHALLENGES.length ? 'ENTER — next challenge · R replay · ESC list' : 'ENTER — challenge list',
    };
    G.phase = 'challengeOver';
    G.aim.active = false;
    return;
  }
  if (G.challengeThrowsLeft <= 0) {
    sound.loseTone();
    G.banner = {
      title: 'THE ICE WINS THIS ONE',
      lines: [G.challenge.goal.text, `Hint: ${G.challenge.hint}`],
      prompt: 'R — retry · ESC — challenge list',
    };
    G.phase = 'challengeOver';
    G.aim.active = false;
    return;
  }
  setMessage(`${G.challenge.goal.text}`, `${G.challengeThrowsLeft} stone${G.challengeThrowsLeft > 1 ? 's' : ''} left. ${G.challenge.hint}`);
  nextTurn();
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
function menuMove(dx, dy) {
  const menu = G.menu;
  const cols = G.screen === 'title' ? 1 : (menu.cols || 4);
  const n = menu.items.length;
  let i = menu.index + dx + dy * cols;
  i = ((i % n) + n) % n;
  if (i !== menu.index) {
    menu.index = i;
    sound.unlock();
    sound.uiHover();
  }
}

function menuSelect() {
  sound.unlock();
  sound.uiClick();
  const menu = G.menu;
  if (G.screen === 'title') {
    const action = TITLE_ITEMS[menu.index].action;
    if (action === 'quick') { G.pendingPick = { mode: 'match' }; showSheetMenu('teams'); }
    else if (action === 'season') showSeason();
    else if (action === 'challenges') showChallengeMenu();
    else if (action === 'practice') { G.pendingPick = { mode: 'practice' }; showSheetMenu('practice'); }
    else if (action === 'help') G.screen = 'help';
    return;
  }
  if (G.screen !== 'menu') return;
  if (menu.kind === 'sheets') {
    G.pendingPick.venue = VENUES[menu.index];
    if (menu.next === 'practice') startPractice(G.pendingPick.venue);
    else showTeamMenu();
  } else if (menu.kind === 'teams') {
    G.pendingPick.rival = TEAMS[menu.index];
    showStoneMenu();
  } else if (menu.kind === 'stones') {
    startMatch({
      mode: 'match', venue: G.pendingPick.venue, rival: G.pendingPick.rival,
      stoneType: STONE_TYPES[menu.index], endsTotal: 8,
    });
  } else if (menu.kind === 'challenges') {
    startChallenge(CHALLENGES[menu.index]);
  }
}

function advanceBanner() {
  if (G.phase === 'endBreak') {
    G.banner = null;
    G.end++;
    beginEnd();
    setMessage(`End ${G.end} — ${G.hammer === 0 ? 'you hold the hammer 🔨' : `${G.rival.name} hold the hammer 🔨`}`,
      'Same sheet, same scars. The ice remembers the last end.');
  } else if (G.phase === 'matchOver') {
    G.banner = null;
    if (G.mode === 'season') showSeason(); else showTitle();
  } else if (G.phase === 'challengeOver') {
    const idx = CHALLENGES.indexOf(G.challenge);
    G.banner = null;
    if (challengeGoalMet() && idx + 1 < CHALLENGES.length) startChallenge(CHALLENGES[idx + 1]);
    else showChallengeMenu();
  }
}

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  keys.add(key === 'shift' ? 'shift' : key);
  sound.unlock();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) e.preventDefault();
  if (G.frozen) return;

  if (key === 'm') {
    const muted = !sound.muted;
    sound.setMuted(muted);
    G.muted = muted;
    store.set('muted', muted);
    return;
  }

  if (G.screen === 'title' || G.screen === 'menu') {
    if (key === 'arrowup' || key === 'w') menuMove(0, -1);
    else if (key === 'arrowdown' || key === 's') menuMove(0, 1);
    else if (key === 'arrowleft' || key === 'a') menuMove(-1, 0);
    else if (key === 'arrowright' || key === 'd') menuMove(1, 0);
    else if (key === 'enter' || key === ' ') menuSelect();
    else if (key === 'escape' && G.screen === 'menu') showTitle();
    return;
  }
  if (G.screen === 'help') {
    if (key === 'escape' || key === 'enter') showTitle();
    return;
  }
  if (G.screen === 'season') {
    if (key === 'escape') showTitle();
    else if (key === 'r') { store.set('season', null); showSeason(); }
    else if (key === 'enter') {
      const s = seasonState();
      if (s.round >= TEAMS.length) { store.set('season', null); showSeason(); }
      else {
        startMatch({
          mode: 'season',
          venue: VENUES[(s.round * 2) % VENUES.length],
          rival: TEAMS[s.round],
          stoneType: STONE_TYPES[s.round % STONE_TYPES.length],
          endsTotal: 6,
          condition: CONDITIONS[s.round % CONDITIONS.length],
        });
      }
    }
    return;
  }

  // In a match / challenge / practice.
  if (key === 'escape') {
    if (G.mode === 'challenge') showChallengeMenu();
    else showTitle();
    return;
  }
  if (G.banner && (key === 'enter' || key === ' ')) return advanceBanner();
  if (G.mode === 'challenge' && key === 'r') return startChallenge(G.challenge);
  if (G.mode === 'practice' && key === 'r') {
    G.stones = [];
    setMessage('Stones cleared — the scars remain', 'Throw into your own grooves, or X to resurface.');
    updateHud();
    return;
  }
  if (G.mode === 'practice' && key === 'x') {
    G.scars.clear();
    G.stones = [];
    setMessage('Ice resurfaced — memory wiped', 'Fresh sheet. Carve the first line.');
    updateHud();
    return;
  }
  if (key === 'c') {
    G.houseView = !G.houseView;
    if (G.phase === 'aim') aimCamera();
    return;
  }
  if (G.phase !== 'aim') return;
  if (['1', '2', '3', '4'].includes(key)) return applyShotCall(Number(key));
  const aim = G.aim;
  if (key === 'arrowup') { aim.power = clamp(aim.power + 0.07, 3.4, aim.drawPower * 1.5); refreshPrediction(); }
  else if (key === 'arrowdown') { aim.power = clamp(aim.power - 0.07, 3.4, aim.drawPower * 1.5); refreshPrediction(); }
  else if (key === 'a' || key === 'arrowleft') { aim.spin = clamp(aim.spin - 0.08, -1, 1); refreshPrediction(); }
  else if (key === 'd' || key === 'arrowright') { aim.spin = clamp(aim.spin + 0.08, -1, 1); refreshPrediction(); }
  else if (key === 'q') { aim.angle = clamp(aim.angle - 0.0022, -0.1, 0.1); refreshPrediction(); }
  else if (key === 'e') { aim.angle = clamp(aim.angle + 0.0022, -0.1, 0.1); refreshPrediction(); }
  else if (key === ' ' || key === 'enter') {
    deliver(0, { angle: aim.angle, power: aim.power, spin: aim.spin });
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase());
});

canvas.addEventListener('mousemove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  if (G.frozen || G.screen !== 'match' || G.phase !== 'aim') return;
  const world = renderer.worldFromScreen(G, mouse.x, mouse.y);
  // Aim from the hack toward the mouse; angle is the fine control.
  const angle = Math.atan2(world.z - 0, Math.max(6, world.x - SHEET.hackX));
  G.aim.angle = clamp(angle, -0.1, 0.1);
  refreshPrediction();
});

canvas.addEventListener('wheel', (e) => {
  if (G.frozen || G.screen !== 'match' || G.phase !== 'aim') return;
  e.preventDefault();
  G.aim.power = clamp(G.aim.power - Math.sign(e.deltaY) * 0.06, 3.4, G.aim.drawPower * 1.5);
  refreshPrediction();
}, { passive: false });

canvas.addEventListener('mousedown', (e) => {
  mouse.down = true;
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  sound.unlock();
  if (G.frozen) return;
  if (G.screen === 'title' || G.screen === 'menu') {
    // Click selects the hovered card if the pointer is over the grid.
    menuSelect();
    return;
  }
  if (G.screen === 'match' && G.banner) return advanceBanner();
  if (G.screen === 'match' && G.phase === 'aim') {
    deliver(0, { angle: G.aim.angle, power: G.aim.power, spin: G.aim.spin });
  }
});
window.addEventListener('mouseup', () => { mouse.down = false; });
window.addEventListener('resize', () => renderer.resize());

// ---------------------------------------------------------------------------
// Posed scenes: title backdrop + screenshot shots (?shot=cover|sweep|sheets|end)
// ---------------------------------------------------------------------------
function poseStones(list) {
  G.stones = list.map(([team, x, z]) => {
    const s = makeStone(team, x, z, null);
    s.delivered = true;
    s.angle = rng() * Math.PI * 2;
    return s;
  });
}

function poseScarredHouse() {
  G.scars.clear();
  // A match's worth of CURVED grooves (stones curl, so scars bend),
  // converging on the house — one deep "highway" groove ends at the
  // button. [x1,z1, controlX,controlZ, x2,z2, depth]
  const curves = [
    [23, -1.95, 34, -1.7, 38.02, -0.06, 1.5], // the highway, bending to the button
    [21, 2.0, 30.5, 1.9, 38.45, 0.62, 1.05],
    [25, -0.7, 32.5, 0.75, 37.5, 0.95, 0.85],
    [24, 1.0, 32, -0.75, 38.8, -0.85, 0.95],
    [28, 2.2, 35, 1.85, 39.3, 1.05, 0.65],
    [26, -2.2, 33.5, -2.0, 37.0, -1.3, 0.75],
    [19, 0.35, 28, -0.9, 35.2, -0.7, 0.6],
  ];
  for (const [x1, z1, cx, cz, x2, z2, d] of curves) {
    G.scars.carveCurve(x1, z1, cx, cz, x2, z2, d);
  }
  // A swept slick trail crossing the grooves.
  for (let i = 0; i <= 22; i++) {
    const t = i / 22;
    G.scars.melt(lerp(30, 37.8, t), lerp(-1.15, 0.18, t), 0.4, 0.13);
  }
}

function poseTitleScene() {
  setVenue(VENUES[5], CONDITIONS[0]);
  setRival(TEAMS[7]);
  poseScarredHouse();
  poseStones([
    [0, 38.12, -0.14], [1, 37.55, 0.62], [0, 38.75, 0.78],
    [1, 36.9, -0.95], [0, 35.6, 0.35], [1, 39.3, -0.6], [0, 37.1, 1.35],
  ]);
  G.camera = { x: 36.2, scale: houseScale() };
  G.cameraGoal = { ...G.camera };
  G.countingStone = G.stones[0];
  G.annotations = [
    { x: 34.4, z: -0.85, text: 'old grooves steer new stones', dx: -300, dy: 165 },
    { x: 38.12, z: -0.14, text: 'counting stone', dx: 235, dy: 175 },
  ];
}

function setupShot(name) {
  G.frozen = true;
  if (name === 'sheets') {
    showSheetMenu('teams');
    G.menu.index = 5;
    G.frozen = true;
    return;
  }
  G.screen = 'match';
  G.mode = 'match';
  G.annotations = [];
  G.endScores = [];
  setVenue(VENUES[5], CONDITIONS[1]);
  setRival(TEAMS[7]);
  G.hud.modeLabel = 'QUICK MATCH';
  G.hud.score = [4, 3];
  G.hammer = 0;
  G.end = 6;
  G.endsTotal = 8;
  poseScarredHouse();
  if (name === 'cover') {
    poseStones([
      [0, 38.1, -0.12], [1, 37.5, 0.66], [0, 38.8, 0.8], [1, 36.85, -1.0],
      [0, 35.55, 0.32], [1, 39.35, -0.62], [0, 37.15, 1.38], [1, 34.9, -0.4],
    ]);
    const slider = makeStone(0, 34.6, -0.99, STONE_TYPES[0]); // on the highway groove
    slider.vx = 2.6; slider.vz = 0.45; slider.moving = true; slider.delivered = true;
    G.stones.push(slider);
    G.brush = {
      x: 35.15, z: -0.82, active: true, visible: true, team: 0,
      trail: Array.from({ length: 16 }, (_, i) => ({ x: 33.2 + i * 0.13, z: -1.38 + i * 0.037 })),
    };
    G.thrown = [6, 6];
    G.endScores = [
      { you: 2, them: 0 }, { you: 0, them: 1 }, { you: 1, them: 0 },
      { you: 0, them: 2 }, { you: 1, them: 0 },
    ]; // sums to the 4-3 on the HUD
    G.annotations = [
      { x: 34.6, z: -0.99, text: 'old groove steers this stone', dx: -95, dy: -112 },
      { x: 35.15, z: -0.82, text: 'sweeping erases scars', dx: 5, dy: 165 },
      { x: 38.1, z: -0.12, text: 'counting stone', dx: 168, dy: -118 },
    ];
    setMessage('End 6 — your stone is riding the old groove home',
      'Sweep to straighten it, or let the scar steer. The ice remembers.');
    G.camera = { x: 36.3, scale: houseScale() };
  } else if (name === 'sweep') {
    poseStones([[1, 38.25, 0.3], [0, 37.6, -0.7], [1, 35.9, 0.9], [0, 39.1, -0.5]]);
    const slider = makeStone(0, 29.5, 0.55, STONE_TYPES[0]);
    slider.vx = 3.4; slider.vz = -0.2; slider.moving = true; slider.delivered = true;
    G.stones.push(slider);
    G.brush = {
      x: 30.05, z: 0.48, active: true, visible: true, team: 0,
      trail: Array.from({ length: 20 }, (_, i) => ({ x: 27.9 + i * 0.11, z: 0.72 - i * 0.013 })),
    };
    G.thrown = [4, 5];
    G.endScores = [
      { you: 2, them: 0 }, { you: 0, them: 1 }, { you: 1, them: 0 },
      { you: 0, them: 2 }, { you: 1, them: 0 },
    ];
    setMessage('SWEEP! Melting the scar away ahead of the stone',
      'Brushing drops friction, straightens curl — and erases grooves.');
    G.camera = { x: 33.4, scale: clamp(renderer.w / 24, 44, 62) };
  } else if (name === 'end') {
    poseStones([
      [0, 38.08, 0.1], [0, 37.62, -0.55], [1, 38.7, 0.72],
      [0, 36.95, 1.05], [1, 35.7, -0.35], [1, 39.4, -0.75],
    ]);
    G.thrown = [8, 8];
    G.banner = {
      title: 'END 6 — YOU SCORE 2',
      lines: [
        'Two points, well read.',
        `Score: You 6 — 3 ${G.rival.name}`,
        'The scars stay — the next end is played on this same written ice.',
      ],
      prompt: 'ENTER / click — next end',
    };
    G.hud.score = [6, 3];
    G.endScores = [
      { you: 2, them: 0 }, { you: 0, them: 1 }, { you: 1, them: 0 },
      { you: 0, them: 2 }, { you: 1, them: 0 }, { you: 2, them: 0 },
    ];
    setMessage('', '');
    G.camera = { x: 36.4, scale: houseScale() };
  }
  G.cameraGoal = { ...G.camera };
  G.controlsHint = '1-4 shot call · mouse aim · wheel power · A/D spin · SPACE deliver · hold mouse/W sweep · C house · ESC quit';
  updateHud();
  G.hud.stonesLeft = [8 - G.thrown[0], 8 - G.thrown[1]];
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let lastTime = performance.now();
function frame(now) {
  const dt = clamp((now - lastTime) / 1000, 0, 0.05);
  lastTime = now;
  G.time += dt;

  if (!G.frozen) {
    if (G.screen === 'match') {
      if (G.phase === 'sliding') updateSliding(dt);
      else if (G.phase === 'aiThink') {
        G.aiTimer -= dt;
        if (G.aiTimer <= 0 && G.aiPlan) {
          setMessage(`${G.rival.skip}: “${G.aiPlan.note}”`,
            `${G.rival.name} throws ${G.aiPlan.type}. Watch the groove it leaves.`);
          deliver(1, G.aiPlan);
        }
      } else if (G.phase === 'pause') {
        G.aiTimer -= dt;
        if (G.aiTimer <= 0) nextTurn();
      }
      G.scars.age(dt);
    }
    // Particles + floaters always drift.
    for (const p of G.particles) {
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.life -= dt;
    }
    G.particles = G.particles.filter((p) => p.life > 0);
    for (const f of G.floaters) f.life -= dt;
    G.floaters = G.floaters.filter((f) => f.life > 0);
    // Smooth camera.
    const k = 1 - Math.exp(-dt * 3.2);
    G.camera.x = lerp(G.camera.x, G.cameraGoal.x, k);
    G.camera.scale = lerp(G.camera.scale, G.cameraGoal.scale, k);
  }

  renderer.draw(G);
  requestAnimationFrame(frame);
}

// Boot: shot scene if asked, else title.
const shot = params.get('shot');
if (shot) setupShot(shot);
else showTitle();
requestAnimationFrame(frame);

// Playtest / automation hooks (also handy for curious players in devtools).
window.__game = {
  G, VENUES, TEAMS, CHALLENGES, STONE_TYPES, CONDITIONS,
  startMatch, startChallenge, startPractice, deliver, showTitle,
  applyShotCall, finishEnd, sound,
  scoreEnd: () => scoreEnd(G.stones),
  setAim(angle, power, spin) {
    G.aim.angle = angle; G.aim.power = power; G.aim.spin = spin;
    refreshPrediction();
  },
};
