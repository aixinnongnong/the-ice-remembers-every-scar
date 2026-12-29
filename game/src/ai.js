// ai.js — rival shot planner for "The Ice Remembers Every Scar".
// Pure, self-contained ES module: no imports, no DOM, no network, and
// planShot never mutates state. The coordinator owns physics; this module
// converts the rival's intention into { angle, power, spin }.
// Sheet: x 0..44, hack (2,0), button (38,0), house radius 1.83, far hog
// line 31.4, back line 40.4, z in -2.6..2.6, stone radius 0.145. Positive
// angle aims toward +z; positive spin curls toward +z late, so we aim off
// to the opposite side and let the stone bend back in.

const HACK = { x: 2, z: 0 };
const BUTTON = { x: 38, z: 0 };
const HOUSE_R = 1.83;
const STONE_R = 0.145;
const BACK_LINE_X = 40.4;
const SHEET_HALF_Z = 2.6;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const distToButton = (s) => dist(s.x, s.z, BUTTON.x, BUTTON.z);
// Bounded bell-shaped noise in [-1,1]; a constant rng (() => 0.5 in tests)
// yields exactly zero error instead of blowing up like Box-Muller would.
const gauss = (rng) => (rng() + rng() + rng() - 1.5) / 1.5;
const frictionOf = (venue) =>
  clamp(venue && Number.isFinite(venue.friction) ? venue.friction : 0.55, 0.2, 1.2);
const curlOf = (venue) =>
  clamp(venue && Number.isFinite(venue.curl) ? venue.curl : 1, 0, 2.5);

// Speed for a stone released at the hack to just reach targetX:
// v = sqrt(2*friction*distance); a button draw is ~5.5..7.2 m/s.
export function drawSpeed(venue, targetX) {
  const tx = targetX && typeof targetX === 'object' ? targetX.x : targetX;
  const d = Math.max(0, (Number.isFinite(tx) ? tx : BUTTON.x) - HACK.x);
  return Math.sqrt(2 * frictionOf(venue) * d);
}

// Score the house: only stones overlapping it (centre within house radius
// + stone radius of the button) count; points are the consecutive run of
// closest stones of the counting team. closest is per-team min distance.
export function evaluateHouse(stones, team) {
  const alive = (stones || []).filter((s) => s && s.alive !== false);
  const closest = { 0: Infinity, 1: Infinity };
  for (const s of alive) closest[s.team] = Math.min(closest[s.team], distToButton(s));
  const inHouse = alive
    .filter((s) => distToButton(s) <= HOUSE_R + STONE_R)
    .sort((a, b) => distToButton(a) - distToButton(b));
  if (!inHouse.length) return { counting: null, points: 0, shotStone: null, closest };
  const counting = inHouse[0].team;
  let points = 0;
  for (const s of inHouse) {
    if (s.team !== counting) break;
    points += 1;
  }
  // A copy, so callers cannot mutate the live stone list through us.
  return { counting, points, shotStone: { ...inHouse[0] }, closest };
}

// --- reading the position -------------------------------------------------

const isGuard = (s) => s.x >= 33 && s.x <= 36.6 && Math.abs(s.z) < 1.2;

// A stone is buried when a guard sits in front of it on roughly its line,
// so a straight takeout would clip the guard first.
function guardInFrontOf(stone, guards) {
  let best = null;
  for (const g of guards) {
    if (g.x < stone.x - 0.3 && Math.abs(g.z - stone.z) < 0.55 &&
        (!best || Math.abs(g.z - stone.z) < Math.abs(best.z - stone.z))) best = g;
  }
  return best;
}

function buildContext(state, rng) {
  const team = state.team === 0 ? 0 : 1;
  const stones = (state.stones || []).filter((s) => s && s.alive !== false);
  const ev = evaluateHouse(stones, team);
  const guards = stones.filter(isGuard);
  const oppShot = ev.shotStone && ev.shotStone.team !== team ? ev.shotStone : null;
  const ownShot = ev.shotStone && ev.shotStone.team === team ? ev.shotStone : null;
  return {
    state, rng, team, opp: 1 - team, stones, ev, oppShot, ownShot,
    ownGuards: guards.filter((s) => s.team === team),
    oppGuards: guards.filter((s) => s.team !== team),
    buriedOpp: oppShot ? guardInFrontOf(oppShot, guards) : null,
    buriedOwn: ownShot ? guardInFrontOf(ownShot, guards) : null,
    skill: clamp(Number.isFinite(state.skill) ? state.skill : 0.8, 0.3, 0.99),
    style: state.style || 'draw',
    scarSense: clamp(Number.isFinite(state.scarSense) ? state.scarSense : 0, 0, 1),
    stonesLeft: Math.max(1, state.stonesLeft || 1),
    oppStonesLeft: Math.max(0, state.oppStonesLeft || 0),
    hammer: !!state.hammer,
    scoreDiff: state.scoreDiff || 0,
    end: state.end || 1,
    endsTotal: state.endsTotal || 8,
  };
}

// How much this rival leans toward hitting things, given style and score.
function aggression(ctx) {
  const base = { draw: -0.6, takeout: 0.85, guard: -0.45,
                 chaos: 0.25, patient: -0.85, aggressive: 1.0 }[ctx.style] ?? 0;
  let a = base;
  if (ctx.scoreDiff < 0) a += 0.25;                 // chasing the game
  if (ctx.end >= ctx.endsTotal - 1) a += 0.2;       // late ends, less patience
  if (ctx.stonesLeft <= 2) a += 0.15;               // running out of stones
  if (!ctx.hammer && ctx.stonesLeft >= 6) a -= 0.1; // early: build the end
  return a;
}

// --- choosing where a draw should finish ----------------------------------

// Score candidate resting spots around the button: close to the button,
// clear of other stones, tucked behind a guard when possible, and — for a
// scar-sensing rival — settled into an old groove, where the ice itself
// helps the stone stay put.
function bestDrawSpot(ctx, behindGuard = false) {
  const candidates = [{ x: BUTTON.x + 0.05, z: 0 }];
  for (const r of [0.4, 0.75, 1.1, 1.45]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      candidates.push({ x: BUTTON.x + Math.cos(a) * r, z: Math.sin(a) * r });
    }
  }
  let best = candidates[0];
  let bestScore = -Infinity;
  for (const c of candidates) {
    if (Math.abs(c.z) > SHEET_HALF_Z - 0.2 || c.x > BACK_LINE_X - 0.2) continue;
    let score = -distToButton(c) * 1.25;
    if (ctx.oppShot && distToButton(c) < distToButton(ctx.oppShot)) score += 0.9;
    let clearance = Infinity;
    for (const s of ctx.stones) clearance = Math.min(clearance, dist(c.x, c.z, s.x, s.z));
    if (clearance < STONE_R * 2 + 0.04) score -= 2.5; // would collide badly
    score += Math.min(clearance, 1.1) * 0.5;
    if (guardInFrontOf(c, ctx.ownGuards)) score += behindGuard ? 0.85 : 0.45;
    if (guardInFrontOf(c, ctx.oppGuards)) score += 0.3; // steal their cover
    if (ctx.scarSense > 0.35 && typeof ctx.state.scarAt === 'function') {
      const scar = ctx.state.scarAt(c.x, c.z);
      if (scar && scar.depth > 0.4) score += scar.depth * ctx.scarSense * 0.5;
    }
    score += ctx.rng() * 0.06; // tiny tie-break jitter, keeps rivals human
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return { x: best.x, z: best.z };
}

function guardSpot(ctx, corner) {
  // Protect the counting stone on its own line, or set a corner guard to
  // build behind later when we hold the hammer.
  if (!corner && ctx.ownShot) return { x: 34.7, z: clamp(ctx.ownShot.z, -0.7, 0.7) };
  const side = ctx.rng() < 0.5 ? -1 : 1;
  return corner ? { x: 34.9, z: side * (0.85 + ctx.rng() * 0.25) }
                : { x: 34.6, z: side * 0.18 };
}

// Our own guard that could be raised/promoted into the house: roughly on
// line with the button, with nothing blocking its path in.
function raisableGuard(ctx) {
  let best = null;
  for (const g of ctx.ownGuards) {
    if (Math.abs(g.z) > 0.65) continue;
    const blocked = ctx.stones.some((s) => s !== g && s.x > g.x &&
      Math.abs(s.z - g.z) < 0.3 && s.x < BUTTON.x + 0.5);
    if (!blocked && (!best || Math.abs(g.z) < Math.abs(best.z))) best = g;
  }
  return best;
}

// Two opponent stones lined up down the sheet invite a double takeout.
function doubleTarget(ctx) {
  const opp = ctx.stones
    .filter((s) => s.team === ctx.opp && distToButton(s) <= HOUSE_R + STONE_R)
    .sort((a, b) => a.x - b.x);
  for (let i = 0; i < opp.length; i++) {
    for (let j = i + 1; j < opp.length; j++) {
      if (Math.abs(opp[i].z - opp[j].z) < 0.28 &&
          opp[j].x - opp[i].x > 0.35 && opp[j].x - opp[i].x < 2.2) return opp[i];
    }
  }
  return null;
}

// --- reading the scars along the intended path ----------------------------

// Sample the groove field along the curved path the stone should travel.
// Reports the deepest groove found, whether it runs with the path (ride it)
// or across it (it will shove the stone sideways), and the shove direction.
// A rival with low scarSense simply does not look, and skates over history.
function readScars(ctx, target, curlDisp) {
  const none = { depth: 0, aligned: false, lateral: 0, ride: false, cross: false };
  if (ctx.scarSense < 0.3 || typeof ctx.state.scarAt !== 'function') return none;
  let worst = none;
  for (let i = 3; i <= 26; i++) {
    const t = i / 26;
    const x = HACK.x + (target.x - HACK.x) * t;
    const z = (target.z - curlDisp) * t + curlDisp * t * t; // aim off, bend in
    const scar = ctx.state.scarAt(x, z);
    if (!scar || !(scar.depth > 0)) continue;
    const mag = Math.hypot(scar.dx || 0, scar.dz || 0);
    if (mag < 1e-6) continue;
    const depth = clamp(scar.depth, 0, 1.5);
    if (depth > worst.depth) {
      worst = { depth, aligned: Math.abs((scar.dx || 0) / mag) > 0.72,
                lateral: (scar.dz || 0) / mag, ride: false, cross: false };
    }
  }
  // Sharper scar-sense notices shallower grooves.
  if (worst.depth >= 0.62 - ctx.scarSense * 0.34) {
    if (worst.aligned) worst.ride = true; else worst.cross = true;
  }
  return worst;
}

// --- turning an intention into angle / power / spin -----------------------

// Pick the curl direction whose curved path keeps most clearance from
// stones we are not trying to hit — how the rival bends around a guard.
function chooseSpinSign(ctx, target, magnitude) {
  let bestSign = target.z >= 0 ? 1 : -1;
  let bestScore = -Infinity;
  for (const sign of [1, -1]) {
    const curlDisp = curlOf(ctx.state.venue) * sign * magnitude * 0.9;
    let clearance = Infinity;
    for (let i = 2; i <= 20; i++) {
      const t = i / 20;
      const x = HACK.x + (target.x - HACK.x) * t;
      const z = (target.z - curlDisp) * t + curlDisp * t * t;
      for (const s of ctx.stones) {
        if (dist(s.x, s.z, target.x, target.z) < 0.22) continue; // the target
        clearance = Math.min(clearance, dist(x, z, s.x, s.z));
      }
    }
    const score = Math.min(clearance, 1.2) + (Math.sign(target.z || sign) === sign ? 0.05 : 0);
    if (score > bestScore) { bestScore = score; bestSign = sign; }
  }
  return bestSign;
}

function makeShot(ctx, decision) {
  const { rng, skill } = ctx;
  const venue = ctx.state.venue || {};
  const target = {
    x: clamp(decision.target.x, 30, BACK_LINE_X + 0.6),
    z: clamp(decision.target.z, -SHEET_HALF_Z + 0.15, SHEET_HALF_Z - 0.15),
  };
  const travel = dist(HACK.x, HACK.z, target.x, target.z);
  // Draws curl a lot; hits stay flatter so the line is truer.
  const hitting = ['takeout', 'peel', 'blank', 'raise', 'hit-and-roll'].includes(decision.type);
  let spinMag = decision.spinMag ?? (hitting ? 0.32 : 0.68);
  if (ctx.style === 'chaos') spinMag = Math.min(1, spinMag + 0.22);
  if (ctx.style === 'patient' && !hitting) spinMag = 0.55;
  let spin = decision.spin ?? chooseSpinSign(ctx, target, spinMag) * spinMag;
  // Curl bends the stone sideways by roughly this much over the trip, so
  // the aim point sits that far on the opposite side of the target.
  const curlDisp = curlOf(venue) * spin * 0.9 * clamp(travel / 36, 0.45, 1.05);
  let aimZ = target.z - curlDisp;

  // The hook: read the old grooves before committing to the line.
  const scars = readScars(ctx, target, curlDisp);
  let scarNote = '';
  let powerScale = 1;
  if (scars.ride) {
    // A groove running with the path carries and guides the stone: trust
    // it, take a touch of weight off, need less curl correction.
    aimZ = target.z - curlDisp * (1 - 0.35 * ctx.scarSense);
    powerScale = 1 - 0.025 * scars.depth * ctx.scarSense;
    scarNote = ', riding the old groove';
  } else if (scars.cross) {
    // A crossing groove shoves the stone along its direction; aim off
    // against the shove and counter some of it with spin.
    const dir = Math.sign(scars.lateral || 1);
    aimZ -= dir * scars.depth * 0.38 * ctx.scarSense;
    spin = clamp(spin - dir * scars.depth * 0.22 * ctx.scarSense, -1, 1);
    scarNote = ', compensating for a crossing scar';
  }

  // Arrive with `impact` speed still on the stone (zero for a draw,
  // several m/s for a peel): v^2 = impact^2 + 2 * friction * distance.
  const impact = decision.impact ?? (hitting ? 2.4 : 0.12);
  const aimTravel = dist(HACK.x, HACK.z, target.x, aimZ);
  let power = Math.sqrt(impact ** 2 + 2 * frictionOf(venue) * aimTravel) * powerScale;
  let angle = Math.atan2(aimZ - HACK.z, target.x - HACK.x);

  // Execution error: the whole difference between a 0.55 and a 0.97 rival.
  const err = 1 - skill;
  const chaosWild = ctx.style === 'chaos' && rng() < 0.16;
  const variance = ctx.style === 'chaos' ? 1.8 : 1;
  angle += gauss(rng) * err * 0.013 * variance * (hitting ? 0.8 : 1);
  power += gauss(rng) * err * 0.11 * variance;
  spin += gauss(rng) * err * 0.4 * variance;
  if (chaosWild) spin = (rng() < 0.5 ? -1 : 1) * (0.85 + rng() * 0.15);

  return {
    angle: clamp(angle, -0.2, 0.2),
    power: clamp(power, 2.5, 9.6),
    spin: clamp(spin, -1, 1),
    type: decision.type,
    target,
    note: decision.note + scarNote + (chaosWild ? ' — wild spin, nobody knows' : ''),
  };
}

// --- the decision itself --------------------------------------------------

function raiseDecision(ctx, guard, note) {
  // Hit our guard hard enough that it, not our stone, travels to the house.
  const promote = Math.sqrt(2 * frictionOf(ctx.state.venue) *
    Math.max(1, BUTTON.x - guard.x)) * 1.15 + 0.3;
  return { type: 'raise', target: { x: guard.x, z: guard.z }, impact: promote, note };
}

function decide(ctx) {
  const { rng } = ctx;
  const agg = aggression(ctx);
  const lastStone = ctx.stonesLeft <= 1;
  const lateGame = ctx.end >= ctx.endsTotal - 1;
  const oppCounting = ctx.ev.counting === ctx.opp;
  const ownCounting = ctx.ev.counting === ctx.team;

  // Chaos rivals occasionally ignore the position entirely.
  if (ctx.style === 'chaos' && !lastStone && rng() < 0.14) {
    const victims = ctx.stones.filter((s) => s.team === ctx.opp);
    if (victims.length && rng() < 0.6) {
      const v = victims[Math.floor(rng() * victims.length)];
      return { type: 'takeout', target: { x: v.x, z: v.z }, impact: 3.1,
               note: 'chaos: smashing whatever is in the way' };
    }
    return { type: 'draw', target: { x: 38.4, z: (rng() < 0.5 ? -1 : 1) * 1.5 },
             spinMag: 0.95, note: 'chaos: huge curl toward the corner' };
  }

  // Blank the end: with hammer, late, tied or losing, one point is worth
  // less than keeping the hammer — remove their counter, or throw through.
  if (ctx.hammer && ctx.stonesLeft <= 2 && lateGame && ctx.scoreDiff <= 0 &&
      ((oppCounting && ctx.ev.points === 1) || (!ctx.ev.counting && ctx.oppStonesLeft === 0))) {
    if (ctx.oppShot) return { type: 'blank', impact: 3.6,
      target: { x: ctx.oppShot.x, z: ctx.oppShot.z },
      note: 'blanking the end to keep the hammer' };
    return { type: 'blank', target: { x: BACK_LINE_X, z: 0 }, impact: 2.6,
             note: 'throwing through to blank the end' };
  }

  // Opponent is counting: the urgent branch.
  if (oppCounting && ctx.oppShot) {
    const shot = ctx.oppShot;
    const dbl = doubleTarget(ctx);
    if (dbl && ctx.ev.points >= 2 && agg > -0.4) {
      return { type: 'takeout', target: { x: dbl.x, z: dbl.z }, impact: 3.3,
               note: 'double takeout to clear the house' };
    }
    if (ctx.buriedOpp) {
      // Can't hit it cleanly: peel the guard, freeze onto it, or draw in
      // behind the same guard.
      if (ctx.stonesLeft > 2 && agg > 0.45 && ctx.style !== 'patient') {
        const g = ctx.buriedOpp;
        return { type: 'peel', target: { x: g.x, z: g.z }, impact: 3.2,
                 note: 'peeling the guard to expose their counter' };
      }
      if (ctx.skill > 0.72 && rng() < 0.55) {
        return { type: 'freeze', target: { x: shot.x - 0.31, z: shot.z },
                 impact: 0.35, note: 'freezing onto their buried shot stone' };
      }
      return { type: 'draw', target: bestDrawSpot(ctx, true),
               note: 'drawing in behind the guard' };
    }
    if (lastStone) {
      // If our second stone counts after a hit, hit; if we need two
      // points, only a desperate draw can get them.
      const needTwo = lateGame && ctx.scoreDiff <= -1;
      const ownSecond = ctx.ev.closest[ctx.team] <= HOUSE_R + STONE_R;
      if (!needTwo && (ownSecond || agg > 0)) {
        return { type: 'takeout', target: { x: shot.x, z: shot.z }, impact: 2.8,
                 note: 'last stone: takeout for the point' };
      }
      return { type: 'draw', target: bestDrawSpot(ctx),
               note: 'desperate draw to out-count them' };
    }
    if (ctx.ev.points >= 2 || agg > 0.25) {
      // Hit-and-roll when their stone is near the edge and the button is
      // open to roll into; a plain takeout otherwise.
      if (distToButton(shot) > 1.15 && ctx.skill > 0.7 && rng() < 0.5) {
        return { type: 'hit-and-roll', target: { x: shot.x, z: shot.z },
                 impact: 1.9, spinMag: 0.55, note: 'hit and roll toward the button' };
      }
      return { type: 'takeout', target: { x: shot.x, z: shot.z },
               impact: agg > 0.7 ? 3.0 : 2.4, note: 'takeout on their shot stone' };
    }
    // One point against us, early, and we like drawing: come in and beat it.
    if (rng() < 0.4 && ctx.skill > 0.7) {
      return { type: 'freeze', target: { x: shot.x - 0.31, z: shot.z },
               impact: 0.35, note: 'freezing to their shot stone' };
    }
    return { type: 'draw', target: bestDrawSpot(ctx),
             note: 'drawing to out-count their stone' };
  }

  // We are counting: protect it, then add to it.
  if (ownCounting) {
    const raise = raisableGuard(ctx);
    if (raise && ctx.stonesLeft <= 3 && ctx.ev.points === 1 && agg > -0.2) {
      return raiseDecision(ctx, raise, 'raising our guard into the house');
    }
    if (!ctx.ownGuards.length && !ctx.buriedOwn && !lastStone &&
        (ctx.style === 'guard' || ctx.style === 'patient' || ctx.hammer || rng() < 0.55)) {
      return { type: 'guard', target: guardSpot(ctx, false),
               note: 'guarding our counting stone' };
    }
    if (ctx.oppGuards.length && agg > 0.6 && ctx.stonesLeft > 2) {
      const g = ctx.oppGuards[0];
      return { type: 'peel', target: { x: g.x, z: g.z }, impact: 3.1,
               note: 'peeling their guard to keep the house open' };
    }
    return { type: 'draw', target: bestDrawSpot(ctx, true),
             note: lastStone ? 'last stone: drawing for another point'
                             : 'drawing behind cover for a second point' };
  }

  // Empty house.
  const raise = raisableGuard(ctx);
  if (raise && ctx.stonesLeft <= 4 && agg > 0.1) {
    return raiseDecision(ctx, raise, 'promoting our guard into the empty house');
  }
  if (ctx.oppGuards.length && ctx.stonesLeft <= 2 && agg > 0.5) {
    const g = ctx.oppGuards[0];
    return { type: 'peel', target: { x: g.x, z: g.z }, impact: 3.2,
             note: 'peeling their guard, no time to draw around it' };
  }
  const wantsGuard = ctx.style === 'guard' || ctx.style === 'patient' ||
    (ctx.hammer && ctx.stonesLeft >= 6 && ctx.style !== 'aggressive' && ctx.style !== 'takeout');
  if (wantsGuard && !lastStone && !ctx.ownGuards.length) {
    return { type: 'guard', target: guardSpot(ctx, ctx.hammer),
             note: ctx.hammer ? 'corner guard, building with the hammer'
                              : 'centre guard to start the end' };
  }
  if (ctx.ownGuards.length || ctx.oppGuards.length) {
    return { type: 'draw', target: bestDrawSpot(ctx, true),
             note: 'drawing in behind the guard' };
  }
  return { type: 'draw', target: bestDrawSpot(ctx),
           note: lastStone ? 'last stone: draw to the button' : 'draw to the button' };
}

// Plan the rival's next shot. rng returns [0,1); defaults to Math.random.
// Returns { angle, power, spin, type, target:{x,z}, note }.
export function planShot(state, rng) {
  const ctx = buildContext(state || {}, typeof rng === 'function' ? rng : Math.random);
  return makeShot(ctx, decide(ctx));
}
