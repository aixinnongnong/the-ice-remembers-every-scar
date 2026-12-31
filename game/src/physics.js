// physics.js — the sheet, the scars, and how stones move on both.
//
// The one idea of this game lives here: the ice is not a passive floor.
// Every moving stone ploughs a groove (a "scar") into the sheet, stored in
// a grid of depth + direction. Later stones that cross a scar are steered
// along it, slowed across it, and trapped by it when they are dying.
// Sweeping melts the surface: friction and curl drop, and the brush erases
// scar depth, leaving a slick trail that refreezes into a shallow rut.
//
// World units are metres. x runs down the sheet (hack at x=2, button at
// x=38), z is lateral (-2.6..2.6, 0 is the centre line).

export const SHEET = {
  length: 44,
  halfWidth: 2.6,
  hackX: 2,
  hogNearX: 8.4, // delivery hog line (release before this)
  hogFarX: 31.4, // a stone must fully cross this to stay in play
  houseX: 38, // button
  houseR: 1.83, // 12-foot ring
  teeX: 38,
  backX: 40.4,
  guardZoneX: 36.2, // free-guard zone: hogFarX .. tee line, centre strip
};

export const STONE_R = 0.145;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------------------
// ScarField: the memory of the ice.
// A grid over the whole sheet; each cell remembers how deep the groove is,
// which way it runs, and how slick (freshly melted) the surface is.
// ---------------------------------------------------------------------------
export class ScarField {
  constructor(cell = 0.2) {
    this.cell = cell;
    this.nx = Math.ceil(SHEET.length / cell);
    this.nz = Math.ceil((SHEET.halfWidth * 2) / cell);
    const n = this.nx * this.nz;
    this.depth = new Float32Array(n); // 0..~1.6
    this.dirX = new Float32Array(n);
    this.dirZ = new Float32Array(n);
    this.slick = new Float32Array(n); // 0..1 melted sheen, fades slowly
    this.totalCarved = 0; // metres of groove laid, for HUD flavour
  }

  index(x, z) {
    const ix = clamp(Math.floor(x / this.cell), 0, this.nx - 1);
    const iz = clamp(Math.floor((z + SHEET.halfWidth) / this.cell), 0, this.nz - 1);
    return iz * this.nx + ix;
  }

  cellCenter(i) {
    const ix = i % this.nx;
    const iz = Math.floor(i / this.nx);
    return {
      x: (ix + 0.5) * this.cell,
      z: (iz + 0.5) * this.cell - SHEET.halfWidth,
    };
  }

  clear() {
    this.depth.fill(0);
    this.dirX.fill(0);
    this.dirZ.fill(0);
    this.slick.fill(0);
    this.totalCarved = 0;
  }

  /** Deepen the groove under a moving stone, blending direction. */
  carve(x, z, dirX, dirZ, amount) {
    if (amount <= 0) return;
    // A stone is wider than one cell: spread over a small cross so grooves
    // read as continuous ribbons rather than dotted lines.
    const spots = [
      [0, 0, 1],
      [this.cell, 0, 0.45],
      [-this.cell, 0, 0.45],
      [0, this.cell, 0.45],
      [0, -this.cell, 0.45],
    ];
    for (const [ox, oz, w] of spots) {
      const i = this.index(x + ox, z + oz);
      const before = this.depth[i];
      const after = Math.min(1.6, before + amount * w);
      this.depth[i] = after;
      // Direction memory: new travel bends the groove toward itself,
      // weighted by how much fresh depth was added.
      const blend = clamp((amount * w) / (after + 0.08), 0, 0.85);
      let nx = this.dirX[i] * (1 - blend) + dirX * blend;
      let nz = this.dirZ[i] * (1 - blend) + dirZ * blend;
      const len = Math.hypot(nx, nz) || 1;
      this.dirX[i] = nx / len;
      this.dirZ[i] = nz / len;
    }
    this.totalCarved += amount;
  }

  /** Carve a straight preset groove (challenge setups, old matches). */
  carveLine(x1, z1, x2, z2, depth) {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(2, Math.ceil(dist / (this.cell * 0.5)));
    const dx = (x2 - x1) / (dist || 1);
    const dz = (z2 - z1) / (dist || 1);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      this.carve(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, dx, dz, depth * 0.5);
    }
  }

  /** Carve a quadratic-bezier groove: start, control point, end.
   *  Real stones curl, so preset scars curve — direction memory follows
   *  the tangent, so later stones are steered around the bend. */
  carveCurve(x1, z1, cx, cz, x2, z2, depth) {
    const approx = Math.hypot(cx - x1, cz - z1) + Math.hypot(x2 - cx, z2 - cz);
    const steps = Math.max(4, Math.ceil(approx / (this.cell * 0.5)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      const x = u * u * x1 + 2 * u * t * cx + t * t * x2;
      const z = u * u * z1 + 2 * u * t * cz + t * t * z2;
      // Tangent of the quadratic bezier at t.
      let tx = 2 * u * (cx - x1) + 2 * t * (x2 - cx);
      let tz = 2 * u * (cz - z1) + 2 * t * (z2 - cz);
      const len = Math.hypot(tx, tz) || 1;
      tx /= len; tz /= len;
      // Small per-step amount: steps are dense, and a light touch keeps
      // the centre row deeper than the cross-spread rows beside it, so
      // the groove reads as one ribbon instead of three stripes.
      this.carve(x, z, tx, tz, depth * 0.22);
    }
  }

  /** Sweeping melts: scars shallow out, surface goes slick. */
  melt(x, z, radius, amount) {
    const r = Math.ceil(radius / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor((z + SHEET.halfWidth) / this.cell);
    for (let iz = cz - r; iz <= cz + r; iz++) {
      if (iz < 0 || iz >= this.nz) continue;
      for (let ix = cx - r; ix <= cx + r; ix++) {
        if (ix < 0 || ix >= this.nx) continue;
        const px = (ix + 0.5) * this.cell - x;
        const pz = (iz + 0.5) * this.cell - SHEET.halfWidth - z;
        const d = Math.hypot(px, pz);
        if (d > radius) continue;
        const fall = 1 - d / radius;
        const i = iz * this.nx + ix;
        this.depth[i] = Math.max(0, this.depth[i] - amount * fall);
        this.slick[i] = Math.min(1, this.slick[i] + amount * 2.2 * fall);
      }
    }
  }

  /** Sample the ice at a point: groove depth/direction and slickness. */
  sample(x, z) {
    const i = this.index(x, z);
    return {
      depth: this.depth[i],
      dx: this.dirX[i],
      dz: this.dirZ[i],
      slick: this.slick[i],
    };
  }

  /** Slick sheen refreezes; scars themselves never heal within a match. */
  age(dt) {
    const fade = Math.exp(-dt * 0.12);
    for (let i = 0; i < this.slick.length; i++) {
      if (this.slick[i] > 0.001) this.slick[i] *= fade;
    }
  }

  /** How scarred is the house area? 0..1, for HUD and AI flavour. */
  houseScarLevel() {
    let sum = 0;
    let count = 0;
    for (let iz = 0; iz < this.nz; iz++) {
      for (let ix = 0; ix < this.nx; ix++) {
        const c = this.cellCenter(iz * this.nx + ix);
        if (Math.hypot(c.x - SHEET.houseX, c.z) < SHEET.houseR + 0.6) {
          sum += this.depth[iz * this.nx + ix];
          count++;
        }
      }
    }
    return count ? clamp(sum / count, 0, 1) : 0;
  }
}

// ---------------------------------------------------------------------------
// Stones
// ---------------------------------------------------------------------------
let nextStoneId = 1;

export function makeStone(team, x, z, stoneType) {
  return {
    id: nextStoneId++,
    team, // 0 = player, 1 = rival
    x, z,
    vx: 0, vz: 0,
    spin: 0, // -1..1, sign = curl direction
    angle: Math.random() * Math.PI * 2, // handle orientation, visual
    alive: true, // still in play
    moving: false,
    delivered: false,
    touchedStone: false, // for hog-line rule
    mass: stoneType ? stoneType.mass : 1,
    grip: stoneType ? stoneType.grip : 1,
    carveRate: stoneType ? stoneType.carve : 1,
    color: stoneType ? stoneType.color : null,
    trail: [], // recent positions, for the brush/scar ribbon render
  };
}

export function stoneSpeed(s) {
  return Math.hypot(s.vx, s.vz);
}

/**
 * Advance every moving stone by dt. env:
 * { venue, condition, scars, sweep: {active, x, z} | null, carveScale }
 * Returns collision events [{a, b, strength, x, z}] for sound/particles.
 */
export function stepStones(stones, dt, env) {
  const { venue, condition, scars } = env;
  const sweep = env.sweep && env.sweep.active ? env.sweep : null;
  const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / sub;
  const events = [];

  for (let step = 0; step < sub; step++) {
    for (const s of stones) {
      if (!s.alive || !s.moving) continue;
      let speed = stoneSpeed(s);
      if (speed <= 0.001) {
        s.moving = false;
        s.vx = 0; s.vz = 0;
        continue;
      }
      const ux = s.vx / speed;
      const uz = s.vz / speed;

      // Base friction for this sheet and condition.
      let decel = (venue.friction * condition.frictionMul) / s.mass;

      // The ice remembers: read the scar under the stone.
      const ice = scars.sample(s.x, s.z);
      const depthN = clamp(ice.depth, 0, 1.2);
      if (depthN > 0.04) {
        const along = ux * ice.dx + uz * ice.dz; // -1..1 alignment
        const aligned = Math.abs(along);
        // Riding a groove lengthwise is easy; climbing out across it
        // costs speed, and the groove walls steer the stone along.
        decel *= 1 - 0.26 * depthN * aligned + 0.55 * depthN * (1 - aligned);
        const steer = depthN * (1 - aligned) * speed * 1.9;
        const sign = along >= 0 ? 1 : -1;
        s.vx += (ice.dx * sign - ux) * steer * h;
        s.vz += (ice.dz * sign - uz) * steer * h;
        // A dying stone in a deep groove settles into it and stops.
        if (speed < 0.32 && depthN > 0.55) decel *= 2.4;
      }
      if (ice.slick > 0.03) decel *= 1 - 0.24 * ice.slick;

      // Curl: lateral acceleration from rotation, strongest as the stone
      // slows (the classic late break). Positive spin curls toward +z.
      let curlAccel =
        0.021 * venue.curl * condition.curlMul * s.grip * s.spin *
        (2.4 / (speed + 1.1));
      // A groove fights the curl: the stone would rather follow the scar.
      curlAccel *= 1 - 0.55 * depthN;

      // Sweeping ahead of the stone melts a slick path: less friction,
      // straighter line, and the brush erases the scars it crosses.
      let swept = false;
      if (sweep) {
        const bx = s.x + ux * 0.42;
        const bz = s.z + uz * 0.42;
        if (Math.hypot(sweep.x - bx, sweep.z - bz) < 0.85) {
          swept = true;
          decel *= 0.78;
          curlAccel *= 0.55;
        }
      }
      s.swept = swept;

      // Apply friction along velocity, curl across it.
      speed = Math.max(0, speed - decel * h);
      const px = -uz; // perpendicular, +spin -> +z side when heading +x
      const pz = ux;
      s.vx = ux * speed + px * curlAccel * h * speed;
      s.vz = uz * speed + pz * curlAccel * h * speed;

      s.x += s.vx * h;
      s.z += s.vz * h;
      s.angle += s.spin * h * 1.6;
      s.spin *= Math.exp(-h * 0.045); // rotation slowly bleeds off

      // Carve the memory of this pass into the sheet — at the trailing
      // edge, so a stone does not surf its own fresh groove; the groove
      // is a gift (or trap) for the stones that come later.
      if (speed > 0.35) {
        const amt =
          h * 0.5 * venue.scar * condition.scarMul * s.carveRate *
          (0.35 + speed / 7) * (env.carveScale ?? 1);
        scars.carve(s.x - ux * 0.34, s.z - uz * 0.34, ux, uz, amt);
      }

      if (speed <= 0.028) {
        s.vx = 0; s.vz = 0;
        s.moving = false;
      }
    }

    // Stone-stone collisions: near-elastic, with a little spin exchange.
    for (let i = 0; i < stones.length; i++) {
      const a = stones[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < stones.length; j++) {
        const b = stones[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        const minDist = STONE_R * 2;
        if (dist >= minDist || dist === 0) continue;
        const nx = dx / dist;
        const nz = dz / dist;
        // Separate the overlap by inverse mass.
        const overlap = minDist - dist;
        const totalMass = a.mass + b.mass;
        a.x -= nx * overlap * (b.mass / totalMass);
        a.z -= nz * overlap * (b.mass / totalMass);
        b.x += nx * overlap * (a.mass / totalMass);
        b.z += nz * overlap * (a.mass / totalMass);
        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const along = rvx * nx + rvz * nz;
        if (along >= 0) continue; // already separating
        const restitution = 0.93;
        const impulse = (-(1 + restitution) * along) / (1 / a.mass + 1 / b.mass);
        a.vx -= (impulse / a.mass) * nx;
        a.vz -= (impulse / a.mass) * nz;
        b.vx += (impulse / b.mass) * nx;
        b.vz += (impulse / b.mass) * nz;
        // Glancing hits trade a little rotation.
        const tangent = rvx * -nz + rvz * nx;
        a.spin = clamp(a.spin + tangent * 0.04, -1.2, 1.2);
        b.spin = clamp(b.spin - tangent * 0.04, -1.2, 1.2);
        a.moving = stoneSpeed(a) > 0.028;
        b.moving = stoneSpeed(b) > 0.028;
        a.touchedStone = true;
        b.touchedStone = true;
        events.push({
          a, b,
          strength: clamp(Math.abs(along) / 4, 0.05, 1),
          x: (a.x + b.x) / 2,
          z: (a.z + b.z) / 2,
        });
      }
    }
  }
  return events;
}

/** Distance from a stone's centre to the button. */
export function distToButton(s) {
  return Math.hypot(s.x - SHEET.houseX, s.z);
}

/** Is the stone counting (touching the house)? */
export function inHouse(s) {
  return s.alive && distToButton(s) <= SHEET.houseR + STONE_R;
}

/**
 * Score an end: only the team with the closest stone scores, one point
 * per stone closer than the opponent's best. Returns
 * {team: 0|1|null, points, counting: [stones]}.
 */
export function scoreEnd(stones) {
  const inPlay = stones
    .filter((s) => inHouse(s))
    .sort((a, b) => distToButton(a) - distToButton(b));
  if (!inPlay.length) return { team: null, points: 0, counting: [] };
  const team = inPlay[0].team;
  const counting = [];
  for (const s of inPlay) {
    if (s.team !== team) break;
    counting.push(s);
  }
  return { team, points: counting.length, counting };
}

/**
 * Predict where a shot ends up (for the aiming guide): simulate a ghost
 * stone on a copy-free read of the scar field, ignoring other stones.
 * Returns sampled points [{x,z}] and the resting spot.
 */
export function predictPath(shot, venue, condition, scars, stoneType) {
  const ghost = makeStone(0, SHEET.hackX, 0, stoneType);
  ghost.vx = Math.cos(shot.angle) * shot.power;
  ghost.vz = Math.sin(shot.angle) * shot.power;
  ghost.spin = shot.spin;
  ghost.moving = true;
  ghost.delivered = true;
  const points = [{ x: ghost.x, z: ghost.z }];
  const quiet = { venue, condition, scars, sweep: null, carveScale: 0 };
  let t = 0;
  while (ghost.moving && t < 30) {
    stepStones([ghost], 1 / 60, quiet);
    t += 1 / 60;
    if (points.length === 0 || Math.hypot(ghost.x - points[points.length - 1].x, ghost.z - points[points.length - 1].z) > 0.55) {
      points.push({ x: ghost.x, z: ghost.z });
    }
    if (Math.abs(ghost.z) > SHEET.halfWidth + 0.4 || ghost.x > SHEET.length) break;
  }
  return { points, rest: { x: ghost.x, z: ghost.z }, time: t };
}
