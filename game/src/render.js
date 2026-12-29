// render.js — drawing the scarred sheet.
//
// Everything is procedural canvas work: pebbled ice from a seeded pattern,
// house rings, the groove field rendered cell by cell (depth = darkness
// and width, direction = segment angle, slick = pale sheen), granite
// stones with team handles, the sweeping brush and its melt trail, a
// whole-sheet minimap, HUD, menus and the title screen. No images, no
// fonts beyond the system stack, no network.

import { SHEET, STONE_R, distToButton } from './physics.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Small deterministic RNG so the ice pebble looks identical every frame.
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TEAM_COLORS = [
  { main: '#e23b3b', dark: '#8f1d1d', name: 'You' },
  { main: '#2b6fe2', dark: '#173f85', name: 'Rival' },
];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 1280;
    this.h = 800;
    this.pebbleCache = new Map();
    this.resize();
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // World (metres) -> screen (px). Camera x is the world x at screen centre;
  // z is centred vertically, +z downward.
  sx(state, x) {
    return this.w / 2 + (x - state.camera.x) * state.camera.scale;
  }
  sz(state, z) {
    return this.h / 2 + 26 + z * state.camera.scale;
  }
  worldFromScreen(state, px, py) {
    return {
      x: state.camera.x + (px - this.w / 2) / state.camera.scale,
      z: (py - this.h / 2 - 26) / state.camera.scale,
    };
  }

  pebblePattern(venue) {
    const key = venue.id + venue.palette.ice;
    if (this.pebbleCache.has(key)) return this.pebbleCache.get(key);
    const c = document.createElement('canvas');
    c.width = 384; c.height = 384;
    const g = c.getContext('2d');
    g.fillStyle = venue.palette.ice;
    g.fillRect(0, 0, 384, 384);
    const rng = mulberry(venue.id.length * 7919 + venue.name.length * 131);
    const density = 900 + venue.pebble * 2600;
    for (let i = 0; i < density; i++) {
      const x = rng() * 384;
      const y = rng() * 384;
      const r = 0.6 + rng() * 1.7;
      g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(70,110,150,0.16)';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // Faint long scratches from a thousand previous matches.
    g.strokeStyle = 'rgba(90,130,170,0.10)';
    for (let i = 0; i < 46; i++) {
      g.lineWidth = 0.7 + rng();
      g.beginPath();
      const y = rng() * 384;
      g.moveTo(rng() * 120, y);
      g.lineTo(240 + rng() * 144, y + (rng() - 0.5) * 26);
      g.stroke();
    }
    const pattern = this.ctx.createPattern(c, 'repeat');
    this.pebbleCache.set(key, pattern);
    return pattern;
  }

  draw(state) {
    const { ctx } = this;
    // Deep surround: arena darkness with a soft vignette glow.
    const bg = ctx.createRadialGradient(
      this.w / 2, this.h / 2, 120, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75,
    );
    bg.addColorStop(0, '#16324a');
    bg.addColorStop(0.55, '#0d2236');
    bg.addColorStop(1, '#060f1a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.w, this.h);

    if (state.screen === 'title') return this.drawTitle(state);
    if (state.screen === 'menu') return this.drawMenu(state);
    if (state.screen === 'help') return this.drawHelp(state);
    if (state.screen === 'season') return this.drawSeason(state);

    this.drawSheet(state);
    this.drawScars(state);
    this.drawAim(state);
    this.drawStones(state);
    this.drawBrush(state);
    this.drawParticles(state);
    this.drawFloaters(state);
    this.drawHud(state);
    if (state.banner) this.drawBanner(state);
  }

  // -- the sheet itself ----------------------------------------------------
  drawSheet(state) {
    const { ctx } = this;
    const { venue, camera } = state;
    const top = this.sz(state, -SHEET.halfWidth);
    const bottom = this.sz(state, SHEET.halfWidth);
    const left = this.sx(state, -1.2);
    const right = this.sx(state, SHEET.length + 0.6);

    // Boards / surround shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.roundRect(left - 14, top - 16, right - left + 28, bottom - top + 40, 18);
    ctx.fill();
    ctx.fillStyle = venue.palette.deep;
    ctx.beginPath();
    ctx.roundRect(left - 8, top - 10, right - left + 16, bottom - top + 28, 14);
    ctx.fill();

    // Ice.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(left, top, right - left, bottom - top, 8);
    ctx.clip();
    ctx.fillStyle = this.pebblePattern(venue);
    // Offset the pattern with the camera so pebble stays glued to the ice.
    ctx.save();
    ctx.translate(-((camera.x * camera.scale) % 384), 0);
    ctx.fillRect(left - 384, top, right - left + 768, bottom - top);
    ctx.restore();
    // Cold sheen sweeping down the sheet.
    const sheen = ctx.createLinearGradient(left, top, right, bottom);
    sheen.addColorStop(0, 'rgba(255,255,255,0.20)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0.02)');
    sheen.addColorStop(1, 'rgba(120,180,230,0.14)');
    ctx.fillStyle = sheen;
    ctx.fillRect(left, top, right - left, bottom - top);

    this.drawHouse(state);
    this.drawLines(state);
    ctx.restore();

    // Side boards with venue name stencilled along them.
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `600 ${Math.max(11, camera.scale * 0.16)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const label = `${venue.name.toUpperCase()} · ${venue.place.toUpperCase()}`;
    for (let x = 6; x < SHEET.length; x += 13) {
      ctx.fillText(label, this.sx(state, x), top - 22);
      ctx.fillText(label, this.sx(state, x + 6.5), bottom + 34);
    }
  }

  drawHouse(state) {
    const { ctx } = this;
    const cx = this.sx(state, SHEET.houseX);
    const cy = this.sz(state, 0);
    const s = state.camera.scale;
    const rings = [
      [SHEET.houseR, '#2b6fe2'],
      [1.22, '#f4f8fc'],
      [0.61, '#e23b3b'],
      [0.15, '#f4f8fc'],
    ];
    for (const [r, color] of rings) {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.arc(cx, cy, r * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Ring edges and the button cross.
    ctx.strokeStyle = 'rgba(20,50,90,0.35)';
    ctx.lineWidth = 1.5;
    for (const [r] of rings) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(20,50,90,0.6)';
    ctx.beginPath();
    ctx.moveTo(cx - 0.15 * s, cy);
    ctx.lineTo(cx + 0.15 * s, cy);
    ctx.moveTo(cx, cy - 0.15 * s);
    ctx.lineTo(cx, cy + 0.15 * s);
    ctx.stroke();
  }

  drawLines(state) {
    const { ctx } = this;
    const s = state.camera.scale;
    const top = this.sz(state, -SHEET.halfWidth);
    const bottom = this.sz(state, SHEET.halfWidth);
    const vline = (x, color, width, dash) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      ctx.moveTo(this.sx(state, x), top);
      ctx.lineTo(this.sx(state, x), bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    // Centre line down the whole sheet.
    ctx.strokeStyle = 'rgba(43,111,226,0.4)';
    ctx.lineWidth = Math.max(1.5, s * 0.03);
    ctx.beginPath();
    ctx.moveTo(this.sx(state, 0), this.sz(state, 0));
    ctx.lineTo(this.sx(state, SHEET.length), this.sz(state, 0));
    ctx.stroke();

    vline(SHEET.hogNearX, 'rgba(226,59,59,0.75)', Math.max(2, s * 0.09));
    vline(SHEET.hogFarX, 'rgba(226,59,59,0.85)', Math.max(2, s * 0.09));
    vline(SHEET.teeX, 'rgba(43,111,226,0.55)', Math.max(1.5, s * 0.045));
    vline(SHEET.backX, 'rgba(20,50,90,0.6)', Math.max(2, s * 0.06));

    // Free-guard zone shading between far hog and tee, centre strip.
    ctx.fillStyle = 'rgba(255,196,64,0.10)';
    ctx.fillRect(
      this.sx(state, SHEET.hogFarX), this.sz(state, -1.22),
      (SHEET.teeX - SHEET.hogFarX) * s, 2.44 * s,
    );

    // The hack: delivery foothold.
    const hx = this.sx(state, SHEET.hackX);
    const hy = this.sz(state, 0);
    ctx.fillStyle = '#33475e';
    ctx.beginPath();
    ctx.roundRect(hx - 0.32 * s, hy - 0.14 * s, 0.5 * s, 0.28 * s, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `600 ${Math.max(10, s * 0.15)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('HACK', hx, hy - 0.3 * s);
    ctx.fillText('HOG', this.sx(state, SHEET.hogFarX), top + 18);
    ctx.fillText('TEE', this.sx(state, SHEET.teeX), top + 18);
  }

  // -- scars: the memory of the ice ---------------------------------------
  drawScars(state) {
    const { ctx } = this;
    const scars = state.scars;
    const s = state.camera.scale;
    const viewHalf = this.w / 2 / s + 1;
    const x0 = state.camera.x - viewHalf;
    const x1 = state.camera.x + viewHalf;
    ctx.lineCap = 'round';
    for (let iz = 0; iz < scars.nz; iz++) {
      for (let ix = 0; ix < scars.nx; ix++) {
        const i = iz * scars.nx + ix;
        const depth = scars.depth[i];
        const slick = scars.slick[i];
        if (depth < 0.035 && slick < 0.05) continue;
        const c = scars.cellCenter(i);
        if (c.x < x0 || c.x > x1) continue;
        const px = this.sx(state, c.x);
        const py = this.sz(state, c.z);
        if (slick >= 0.05) {
          // Melted sheen: pale glassy patch where the brush has been.
          ctx.fillStyle = `rgba(190,230,255,${0.10 + slick * 0.22})`;
          ctx.beginPath();
          ctx.arc(px, py, scars.cell * s * 0.72, 0, Math.PI * 2);
          ctx.fill();
        }
        if (depth >= 0.035) {
          const d = Math.min(1.3, depth);
          const half = scars.cell * s * (0.55 + d * 0.35);
          const dx = scars.dirX[i];
          const dz = scars.dirZ[i];
          // Groove shadow, then a bright lip on one side: carved, not drawn.
          ctx.strokeStyle = `rgba(38,74,116,${0.16 + d * 0.42})`;
          ctx.lineWidth = Math.max(1.2, s * 0.045 * (0.5 + d));
          ctx.beginPath();
          ctx.moveTo(px - dx * half, py - dz * half);
          ctx.lineTo(px + dx * half, py + dz * half);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255,255,255,${0.10 + d * 0.30})`;
          ctx.lineWidth = Math.max(0.8, s * 0.02 * (0.5 + d));
          ctx.beginPath();
          ctx.moveTo(px - dx * half - dz * 2, py - dz * half + dx * 2);
          ctx.lineTo(px + dx * half - dz * 2, py + dz * half + dx * 2);
          ctx.stroke();
        }
      }
    }
  }

  // -- stones ---------------------------------------------------------------
  drawStones(state) {
    const { ctx } = this;
    const s = state.camera.scale;
    // Counting stone gets a pulsing halo so the score reads at a glance.
    const counting = state.countingStone;
    for (const stone of state.stones) {
      if (!stone.alive) continue;
      const px = this.sx(state, stone.x);
      const py = this.sz(state, stone.z);
      if (px < -80 || px > this.w + 80) continue;
      const r = Math.max(7, STONE_R * s);
      const team = state.teamColors[stone.team];

      // Contact shadow, offset down-sheet.
      ctx.fillStyle = 'rgba(15,40,70,0.35)';
      ctx.beginPath();
      ctx.ellipse(px + r * 0.16, py + r * 0.34, r * 1.02, r * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();

      if (counting && counting.id === stone.id) {
        const pulse = 1 + Math.sin(state.time * 4) * 0.08;
        ctx.strokeStyle = 'rgba(255,196,64,0.95)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(px, py, r * 1.45 * pulse, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Granite body.
      const body = ctx.createRadialGradient(px - r * 0.35, py - r * 0.4, r * 0.15, px, py, r);
      body.addColorStop(0, '#aeb9c4');
      body.addColorStop(0.55, '#6d7a88');
      body.addColorStop(1, '#3d4754');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      // Running band (the polished ring that actually touches ice).
      ctx.strokeStyle = 'rgba(230,240,250,0.55)';
      ctx.lineWidth = Math.max(1, r * 0.10);
      ctx.beginPath();
      ctx.arc(px, py, r * 0.86, 0, Math.PI * 2);
      ctx.stroke();
      // Speckle.
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      for (let k = 0; k < 5; k++) {
        const a = stone.id * 1.7 + k * 2.39;
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * r * 0.55, py + Math.sin(a) * r * 0.55, r * 0.07, 0, Math.PI * 2);
        ctx.fill();
      }
      // Coloured top + handle, rotating with the stone's spin.
      ctx.fillStyle = team.main;
      ctx.beginPath();
      ctx.arc(px, py, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = team.dark;
      ctx.lineWidth = Math.max(1.5, r * 0.09);
      ctx.beginPath();
      ctx.arc(px, py, r * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(stone.angle);
      ctx.strokeStyle = '#f2f6fb';
      ctx.lineWidth = Math.max(2.5, r * 0.20);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.38, 0);
      ctx.lineTo(r * 0.38, 0);
      ctx.stroke();
      ctx.fillStyle = '#f2f6fb';
      ctx.beginPath();
      ctx.arc(r * 0.38, 0, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Specular kiss.
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.ellipse(px - r * 0.34, py - r * 0.42, r * 0.22, r * 0.12, -0.6, 0, Math.PI * 2);
      ctx.fill();

      // Speed streaks while sliding.
      const speed = Math.hypot(stone.vx, stone.vz);
      if (stone.moving && speed > 1.2) {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 2;
        for (let k = -1; k <= 1; k++) {
          const off = k * r * 0.5;
          const ux = stone.vx / speed;
          const uz = stone.vz / speed;
          ctx.beginPath();
          ctx.moveTo(px - ux * r * 1.2 - uz * off, py - uz * r * 1.2 + ux * off);
          ctx.lineTo(px - ux * (r + speed * 0.16 * s * 0.12) - uz * off,
                     py - uz * (r + speed * 0.16 * s * 0.12) + ux * off);
          ctx.stroke();
        }
      }
    }
  }

  // -- aiming ----------------------------------------------------------------
  drawAim(state) {
    if (!state.aim || !state.aim.active) return;
    const { ctx } = this;
    const s = state.camera.scale;
    const aim = state.aim;
    // Predicted path over the scarred ice (ghost simulation, no stones).
    if (aim.predicted && aim.predicted.points.length > 1) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      aim.predicted.points.forEach((p, i) => {
        if (i === 0) return;
        const fade = 1 - i / aim.predicted.points.length;
        ctx.globalAlpha = 0.25 + fade * 0.65;
        ctx.beginPath();
        ctx.arc(this.sx(state, p.x), this.sz(state, p.z), Math.max(2, s * 0.035), 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      const rest = aim.predicted.rest;
      const rx = this.sx(state, rest.x);
      const ry = this.sz(state, rest.z);
      ctx.strokeStyle = '#ffc440';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(rx, ry, Math.max(9, STONE_R * s), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(rx - 12, ry); ctx.lineTo(rx + 12, ry);
      ctx.moveTo(rx, ry - 12); ctx.lineTo(rx, ry + 12);
      ctx.stroke();
      // Distance-to-button readout on the ghost.
      const d = Math.hypot(rest.x - SHEET.houseX, rest.z);
      ctx.fillStyle = 'rgba(6,20,36,0.78)';
      ctx.beginPath();
      ctx.roundRect(rx - 52, ry - 44, 104, 24, 7);
      ctx.fill();
      ctx.fillStyle = '#ffe9b0';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(d < 0.2 ? 'ON THE BUTTON' : `${d.toFixed(2)} m to button`, rx, ry - 27);
    }
    // Delivery stone waiting at the hack.
    const hx = this.sx(state, SHEET.hackX);
    const hy = this.sz(state, 0);
    ctx.strokeStyle = 'rgba(255,196,64,0.8)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(hx, hy, Math.max(10, STONE_R * s * 1.25), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    this.drawShotMeters(state);
  }

  drawShotMeters(state) {
    const { ctx } = this;
    const aim = state.aim;
    const x = 26;
    const y = this.h - 148;
    const w = 300;
    ctx.fillStyle = 'rgba(6,20,36,0.82)';
    ctx.beginPath();
    ctx.roundRect(x - 12, y - 34, w + 24, 158, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(140,190,240,0.35)';
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cfe6ff';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('DELIVERY', x, y - 14);

    // Power bar with draw / takeout zones marked.
    const drawP = aim.drawPower;
    const frac = clamp(aim.power / (drawP * 1.45), 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(x, y, w, 16, 6); ctx.fill();
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, '#57c7e8');
    grad.addColorStop(0.62, '#ffc440');
    grad.addColorStop(1, '#e23b3b');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.roundRect(x, y, w * frac, 16, 6); ctx.fill();
    const drawX = x + w * clamp(drawP / (drawP * 1.45), 0, 1);
    ctx.fillStyle = '#fff';
    ctx.fillRect(drawX - 1, y - 4, 2, 24);
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillStyle = '#9fc6ee';
    ctx.fillText('GUARD', x + 4, y + 32);
    ctx.textAlign = 'center';
    ctx.fillText('DRAW', drawX, y + 32);
    ctx.textAlign = 'right';
    ctx.fillText('TAKEOUT', x + w - 4, y + 32);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(`Power ${aim.power.toFixed(2)} m/s`, x, y + 54);

    // Spin dial.
    const cy = y + 88;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, cy); ctx.lineTo(x + w, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + w / 2, cy - 8); ctx.lineTo(x + w / 2, cy + 8); ctx.stroke();
    const spinX = x + w / 2 + aim.spin * (w / 2 - 8);
    ctx.fillStyle = '#ffc440';
    ctx.beginPath(); ctx.arc(spinX, cy, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 14px system-ui, sans-serif';
    const spinLabel = Math.abs(aim.spin) < 0.08
      ? 'Spin: dead straight'
      : `Spin: ${aim.spin > 0 ? 'in-turn ↷' : 'out-turn ↶'} ${Math.abs(aim.spin).toFixed(2)}`;
    ctx.fillText(spinLabel, x, cy + 30);
    ctx.fillStyle = '#9fc6ee';
    ctx.font = '500 12px system-ui, sans-serif';
    ctx.fillText('Mouse aim · wheel / ↑↓ power · A/D spin · SPACE deliver', x, cy + 50);
  }

  // -- brush, particles, floaters ---------------------------------------------
  drawBrush(state) {
    const brush = state.brush;
    if (!brush || !brush.visible) return;
    const { ctx } = this;
    const s = state.camera.scale;
    const px = this.sx(state, brush.x);
    const py = this.sz(state, brush.z);
    const team = state.teamColors[brush.team || 0];
    // Melt trail behind the brush head.
    if (brush.trail && brush.trail.length > 1) {
      ctx.strokeStyle = brush.active ? 'rgba(170,225,255,0.55)' : 'rgba(170,225,255,0.22)';
      ctx.lineWidth = Math.max(6, s * 0.16);
      ctx.lineCap = 'round';
      ctx.beginPath();
      brush.trail.forEach((p, i) => {
        const tx = this.sx(state, p.x);
        const ty = this.sz(state, p.z);
        if (i === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty);
      });
      ctx.stroke();
    }
    // Handle angling up-sheet, head across the ice.
    const sway = brush.active ? Math.sin(state.time * 26) * s * 0.05 : 0;
    ctx.strokeStyle = '#5a4632';
    ctx.lineWidth = Math.max(3, s * 0.045);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px + sway, py);
    ctx.lineTo(px - s * 0.85, py - s * 0.95);
    ctx.stroke();
    ctx.save();
    ctx.translate(px + sway, py);
    ctx.rotate(brush.active ? Math.sin(state.time * 26) * 0.16 : 0.1);
    ctx.fillStyle = team.main;
    ctx.beginPath();
    ctx.roundRect(-s * 0.30, -s * 0.085, s * 0.60, s * 0.17, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = -4; i <= 4; i++) {
      ctx.fillRect(i * s * 0.062 - 1, s * 0.06, 2, s * 0.09);
    }
    ctx.restore();
    if (brush.active) {
      ctx.fillStyle = '#fff';
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SWEEP!', px, py - s * 0.42);
    }
  }

  drawParticles(state) {
    const { ctx } = this;
    for (const p of state.particles) {
      const px = this.sx(state, p.x);
      const py = this.sz(state, p.z);
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawFloaters(state) {
    const { ctx } = this;
    ctx.textAlign = 'center';
    for (const f of state.floaters) {
      const px = this.sx(state, f.x);
      const py = this.sz(state, f.z) - (1 - f.life / f.maxLife) * 54;
      ctx.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
      ctx.font = '800 21px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(6,20,36,0.75)';
      const w = ctx.measureText(f.text).width + 22;
      ctx.beginPath();
      ctx.roundRect(px - w / 2, py - 24, w, 32, 9);
      ctx.fill();
      ctx.fillStyle = f.color || '#ffe9b0';
      ctx.fillText(f.text, px, py);
    }
    ctx.globalAlpha = 1;
  }

  // -- HUD ---------------------------------------------------------------------
  drawHud(state) {
    const { ctx } = this;
    const hud = state.hud;
    // Top bar.
    ctx.fillStyle = 'rgba(6,20,36,0.86)';
    ctx.fillRect(0, 0, this.w, 64);
    ctx.fillStyle = 'rgba(140,190,240,0.35)';
    ctx.fillRect(0, 64, this.w, 1.5);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = '800 19px system-ui, sans-serif';
    ctx.fillText(hud.modeLabel || 'MATCH', 22, 30);
    ctx.fillStyle = '#9fc6ee';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText(`${state.venue.name} · ${state.condition.name} · ${state.venue.tempC}°C`, 22, 52);

    // Score block, centre: END n · YOU a — b RIVAL · hammer marker.
    const cx = this.w / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9fc6ee';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText(hud.endLabel || '', cx, 20);
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillStyle = state.teamColors[0].main;
    ctx.textAlign = 'right';
    ctx.fillText(String(hud.score[0]), cx - 26, 54);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText('—', cx, 54);
    ctx.fillStyle = state.teamColors[1].main;
    ctx.textAlign = 'left';
    ctx.fillText(String(hud.score[1]), cx + 26, 54);
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = '#cfe6ff';
    ctx.textAlign = 'right';
    ctx.fillText('YOU', cx - 74, 54);
    ctx.textAlign = 'left';
    ctx.fillText(hud.rivalName || 'RIVAL', cx + 74, 54);
    // Hammer icon beside whoever throws last.
    const hammerX = hud.hammer === 0 ? cx - 118 : cx + 118 + (hud.rivalName || 'RIVAL').length * 7;
    ctx.font = '16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔨', hammerX, 54);

    // Stones remaining as pips, right side.
    const pip = (team, count, y) => {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i < count ? state.teamColors[team].main : 'rgba(255,255,255,0.16)';
        ctx.beginPath();
        ctx.arc(this.w - 196 + i * 21, y, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };
    pip(0, hud.stonesLeft[0], 22);
    pip(1, hud.stonesLeft[1], 46);
    ctx.fillStyle = '#9fc6ee';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('stones', this.w - 210, 26);
    ctx.fillText('left', this.w - 210, 50);

    this.drawMinimap(state);

    // Message line under the bar.
    if (hud.message) {
      ctx.textAlign = 'center';
      ctx.font = '700 19px system-ui, sans-serif';
      const w = ctx.measureText(hud.message).width + 44;
      ctx.fillStyle = 'rgba(6,20,36,0.78)';
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, 76, w, hud.subMessage ? 58 : 38, 11);
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,190,240,0.35)';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(hud.message, cx, 101);
      if (hud.subMessage) {
        ctx.fillStyle = '#9fc6ee';
        ctx.font = '500 13.5px system-ui, sans-serif';
        ctx.fillText(hud.subMessage, cx, 123);
      }
    }

    // Ice-memory meter, bottom right: how scarred the house has become.
    const scarLevel = state.scars.houseScarLevel();
    const mx = this.w - 286;
    const my = this.h - 64;
    ctx.fillStyle = 'rgba(6,20,36,0.82)';
    ctx.beginPath();
    ctx.roundRect(mx - 12, my - 26, 262, 58, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(140,190,240,0.35)';
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cfe6ff';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('ICE MEMORY — scars in the house', mx, my - 8);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(mx, my + 2, 238, 12, 5); ctx.fill();
    const grad = ctx.createLinearGradient(mx, 0, mx + 238, 0);
    grad.addColorStop(0, '#57c7e8');
    grad.addColorStop(1, '#e23b3b');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.roundRect(mx, my + 2, 238 * clamp(scarLevel, 0, 1), 12, 5); ctx.fill();
    ctx.fillStyle = '#9fc6ee';
    ctx.font = '500 11.5px system-ui, sans-serif';
    ctx.fillText(
      scarLevel < 0.12 ? 'fresh ice — write the first grooves'
        : scarLevel < 0.35 ? 'grooves forming — stones will follow them'
        : scarLevel < 0.6 ? 'deep memory — read every scar before you throw'
        : 'the sheet is a palimpsest — ride grooves or sweep them away',
      mx, my + 28,
    );

    // Controls hint, bottom centre.
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(207,230,255,0.75)';
    ctx.font = '500 12.5px system-ui, sans-serif';
    ctx.fillText(state.controlsHint || '', cx, this.h - 14);
  }

  drawMinimap(state) {
    const { ctx } = this;
    const w = Math.min(560, this.w * 0.44);
    const h = 34;
    const x = this.w / 2 - w / 2;
    const y = this.h - 96;
    ctx.fillStyle = 'rgba(6,20,36,0.82)';
    ctx.beginPath();
    ctx.roundRect(x - 8, y - 8, w + 16, h + 16, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(140,190,240,0.35)';
    ctx.stroke();
    // Ice strip.
    ctx.fillStyle = state.venue.palette.ice;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 5);
    ctx.fill();
    const mx = (wx) => x + ((wx + 1) / (SHEET.length + 2)) * w;
    const mz = (wz) => y + h / 2 + (wz / SHEET.halfWidth) * (h / 2 - 3);
    // House + hog lines on the strip.
    ctx.fillStyle = '#2b6fe2';
    ctx.beginPath();
    ctx.arc(mx(SHEET.houseX), mz(0), (SHEET.houseR / (SHEET.length + 2)) * w, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e23b3b';
    ctx.beginPath();
    ctx.arc(mx(SHEET.houseX), mz(0), 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(226,59,59,0.8)';
    ctx.lineWidth = 1.5;
    for (const lx of [SHEET.hogNearX, SHEET.hogFarX]) {
      ctx.beginPath();
      ctx.moveTo(mx(lx), y + 2);
      ctx.lineTo(mx(lx), y + h - 2);
      ctx.stroke();
    }
    // Scar smudges on the strip.
    ctx.fillStyle = 'rgba(38,74,116,0.5)';
    const scars = state.scars;
    for (let iz = 0; iz < scars.nz; iz += 2) {
      for (let ix = 0; ix < scars.nx; ix += 2) {
        if (scars.depth[iz * scars.nx + ix] < 0.25) continue;
        const c = scars.cellCenter(iz * scars.nx + ix);
        ctx.fillRect(mx(c.x) - 1.5, mz(c.z) - 1.5, 3, 3);
      }
    }
    // Stones.
    for (const stone of state.stones) {
      if (!stone.alive) continue;
      ctx.fillStyle = state.teamColors[stone.team].main;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx(stone.x), mz(stone.z), 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Camera window.
    const viewHalf = this.w / 2 / state.camera.scale;
    ctx.strokeStyle = 'rgba(255,196,64,0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(mx(state.camera.x - viewHalf), y - 3,
      mx(state.camera.x + viewHalf) - mx(state.camera.x - viewHalf), h + 6, 5);
    ctx.stroke();
  }

  drawBanner(state) {
    const { ctx } = this;
    const b = state.banner;
    const cx = this.w / 2;
    const cy = this.h / 2 - 40;
    ctx.fillStyle = 'rgba(6,20,36,0.88)';
    ctx.beginPath();
    ctx.roundRect(cx - 340, cy - 96, 680, b.lines.length * 30 + 118, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,64,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffc440';
    ctx.font = '800 38px system-ui, sans-serif';
    ctx.fillText(b.title, cx, cy - 44);
    ctx.fillStyle = '#e8f3ff';
    ctx.font = '500 18px system-ui, sans-serif';
    b.lines.forEach((line, i) => ctx.fillText(line, cx, cy + 2 + i * 30));
    if (b.prompt) {
      ctx.fillStyle = '#9fc6ee';
      ctx.font = '700 15px system-ui, sans-serif';
      const blink = 0.55 + Math.sin(state.time * 4) * 0.45;
      ctx.globalAlpha = blink;
      ctx.fillText(b.prompt, cx, cy + 16 + b.lines.length * 30);
      ctx.globalAlpha = 1;
    }
  }

  // -- full screens --------------------------------------------------------------
  drawTitle(state) {
    const { ctx } = this;
    // Demo scarred sheet behind the title (state carries a posed scene).
    this.drawSheet(state);
    this.drawScars(state);
    this.drawStones(state);
    ctx.fillStyle = 'rgba(5,16,28,0.55)';
    ctx.fillRect(0, 0, this.w, this.h);

    const cx = this.w / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffc440';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText('A  C U R L I N G  G A M E  W H E R E  T H E  S H E E T  F I G H T S  B A C K', cx, 118);
    ctx.fillStyle = '#fff';
    ctx.font = '900 76px system-ui, sans-serif';
    ctx.fillText('THE ICE REMEMBERS', cx, 196);
    ctx.fillStyle = '#8fd0ff';
    ctx.fillText('EVERY SCAR', cx, 272);
    ctx.fillStyle = '#e8f3ff';
    ctx.font = '500 20px system-ui, sans-serif';
    ctx.fillText('Every stone carves a groove the next stone must read, ride, or sweep away.', cx, 318);
    ctx.fillStyle = '#9fc6ee';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText(state.titleStats || '', cx, 350);

    // Menu items.
    const items = state.menu.items;
    items.forEach((item, i) => {
      const y = 420 + i * 56;
      const selected = i === state.menu.index;
      if (selected) {
        ctx.fillStyle = 'rgba(255,196,64,0.16)';
        ctx.beginPath();
        ctx.roundRect(cx - 270, y - 34, 540, 48, 12);
        ctx.fill();
        ctx.strokeStyle = '#ffc440';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.fillStyle = selected ? '#fff' : '#cfe6ff';
      ctx.font = `${selected ? '800' : '600'} 24px system-ui, sans-serif`;
      ctx.fillText(item.label, cx, y);
      if (item.sub) {
        ctx.fillStyle = '#7fa8cc';
        ctx.font = '500 13.5px system-ui, sans-serif';
        ctx.fillText(item.sub, cx, y + 20);
      }
    });
    ctx.fillStyle = 'rgba(207,230,255,0.8)';
    ctx.font = '500 13.5px system-ui, sans-serif';
    ctx.fillText('↑↓ choose · ENTER select · M mute · mouse works too', cx, this.h - 30);
  }

  drawMenu(state) {
    const { ctx } = this;
    const menu = state.menu;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 40px system-ui, sans-serif';
    ctx.fillText(menu.title, this.w / 2, 84);
    if (menu.subtitle) {
      ctx.fillStyle = '#9fc6ee';
      ctx.font = '500 16px system-ui, sans-serif';
      ctx.fillText(menu.subtitle, this.w / 2, 114);
    }
    // Grid of cards (venues / teams / challenges).
    const cols = menu.cols || 4;
    const cardW = Math.min(292, (this.w - 120) / cols);
    const rows = Math.ceil(menu.items.length / cols);
    // Fit every row on screen (24 sheets, 60 challenges) by shrinking cards.
    const cardH = Math.min(menu.cardH || 118, (this.h - 146 - 46) / rows - 12);
    const gridW = cols * cardW + (cols - 1) * 14;
    const startX = this.w / 2 - gridW / 2;
    const startY = 146;
    menu.items.forEach((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = startX + col * (cardW + 14);
      const y = startY + row * (cardH + 12);
      const selected = i === menu.index;
      ctx.fillStyle = selected ? 'rgba(255,196,64,0.18)' : 'rgba(16,42,68,0.88)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 13);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffc440' : 'rgba(140,190,240,0.30)';
      ctx.lineWidth = selected ? 2.5 : 1.2;
      ctx.stroke();
      if (item.swatch) {
        ctx.fillStyle = item.swatch;
        ctx.beginPath();
        ctx.roundRect(x + 12, y + 12, 34, 34, 8);
        ctx.fill();
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.font = '700 16.5px system-ui, sans-serif';
      const titleX = item.swatch ? x + 56 : x + 14;
      ctx.fillText(item.label, titleX, y + 30, cardW - (titleX - x) - 10);
      ctx.fillStyle = '#9fc6ee';
      const compact = cardH < 100;
      ctx.font = `500 ${compact ? 11.5 : 12.5}px system-ui, sans-serif`;
      const maxLines = compact ? 3 : 4;
      (item.lines || []).slice(0, maxLines).forEach((line, li) => {
        ctx.fillText(line, x + 14, y + (compact ? 50 : 56) + li * (compact ? 14.5 : 17), cardW - 24);
      });
      if (item.badge) {
        ctx.fillStyle = '#ffc440';
        ctx.font = '800 12px system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(item.badge, x + cardW - 12, y + 24);
        ctx.textAlign = 'left';
      }
    });
    void rows;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(207,230,255,0.85)';
    ctx.font = '500 14px system-ui, sans-serif';
    ctx.fillText(menu.footer || 'Arrows choose · ENTER select · ESC back', this.w / 2, this.h - 28);
  }

  drawHelp(state) {
    const { ctx } = this;
    const cx = this.w / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 40px system-ui, sans-serif';
    ctx.fillText('HOW TO PLAY', cx, 84);
    ctx.fillStyle = '#8fd0ff';
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.fillText('The ice remembers every scar. Plan for the sheet you are creating, not the one you found.', cx, 118);
    const rows = [
      ['Aim', 'Mouse points the delivery. The dotted ghost shows where the stone would rest — scars included.'],
      ['Power', 'Mouse wheel or ↑ / ↓. Guard ≈ short, Draw ≈ button, Takeout ≈ remove a stone.'],
      ['Spin', 'A / D (or ← / →) sets in-turn / out-turn. Spin curls the stone late, as it slows.'],
      ['Deliver', 'SPACE or click. Then sweep: hold mouse button or W and brush ahead of the stone.'],
      ['Sweeping', 'Melts the surface: less friction, straighter line — and it erases scars it crosses.'],
      ['Scars', 'Every stone carves a groove. Later stones ride grooves lengthwise, fight across them,'],
      ['', 'and dying stones settle into deep ones. Deep-ice sheets scar fast; sweep to rewrite.'],
      ['Scoring', 'Closest stone to the button scores; one point per stone closer than the rival’s best.'],
      ['Hammer', 'Last stone of the end. Score and you give it up; blank the end and you keep it.'],
      ['Rules', 'Stones short of the far hog line are removed. Free guards (hog→tee, centre) are protected'],
      ['', 'for the first five stones. Out the sides or past the back line: gone.'],
      ['Camera', 'Follows the stone; C toggles house view while aiming. SHIFT fast-forwards a slide.'],
    ];
    ctx.textAlign = 'left';
    rows.forEach(([key, text], i) => {
      const y = 172 + i * 40;
      ctx.fillStyle = '#ffc440';
      ctx.font = '800 17px system-ui, sans-serif';
      ctx.fillText(key, cx - 470, y);
      ctx.fillStyle = '#e8f3ff';
      ctx.font = '500 16.5px system-ui, sans-serif';
      ctx.fillText(text, cx - 340, y);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(207,230,255,0.85)';
    ctx.font = '500 14px system-ui, sans-serif';
    ctx.fillText('ESC or ENTER — back', cx, this.h - 34);
    void state;
  }

  drawSeason(state) {
    const { ctx } = this;
    const cx = this.w / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 40px system-ui, sans-serif';
    ctx.fillText('SEASON LADDER', cx, 84);
    ctx.fillStyle = '#9fc6ee';
    ctx.font = '500 16px system-ui, sans-serif';
    ctx.fillText(state.season.subtitle, cx, 114);
    const rows = state.season.rows;
    rows.forEach((row, i) => {
      const y = 160 + i * 42;
      const isYou = row.you;
      if (isYou) {
        ctx.fillStyle = 'rgba(255,196,64,0.16)';
        ctx.beginPath();
        ctx.roundRect(cx - 380, y - 28, 760, 38, 10);
        ctx.fill();
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = isYou ? '#ffc440' : '#7fa8cc';
      ctx.font = '800 17px system-ui, sans-serif';
      ctx.fillText(String(i + 1), cx - 350, y);
      ctx.fillStyle = row.color || '#fff';
      ctx.beginPath();
      ctx.arc(cx - 308, y - 6, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `${isYou ? '800' : '600'} 18px system-ui, sans-serif`;
      ctx.fillText(row.name, cx - 286, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#cfe6ff';
      ctx.font = '600 16px system-ui, sans-serif';
      ctx.fillText(row.record, cx + 190, y);
      ctx.fillStyle = '#ffc440';
      ctx.font = '800 18px system-ui, sans-serif';
      ctx.fillText(`${row.points} pts`, cx + 350, y);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(207,230,255,0.85)';
    ctx.font = '500 14px system-ui, sans-serif';
    ctx.fillText(state.season.footer, cx, this.h - 34);
  }
}

export { lerp };
