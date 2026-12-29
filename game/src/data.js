// data.js — static content for "The Ice Remembers Every Scar".
//
// A curling game where every stone carves a permanent groove into the
// sheet. Later stones follow those scars, deflect off their lips, or
// settle into them and refuse to leave. Sweeping melts a slick trail
// that refreezes into ruts of its own.
//
// World coordinates (shared with the physics and renderer):
//   x runs along the sheet, 0..44. Delivery hack at x = 2, the house
//   (button) is centred at x = 38 with radius 1.83, the far hog line
//   sits at x = 31.4 and the back line at x = 40.4.
//   z is lateral, -2.6..2.6, with 0 on the centre line.
//   A stone has radius 0.145.
//
// This module is pure data plus two tiny lookups. No imports, no
// network, no external assets — everything a menu needs is here.
//
// How the numbers compose in a match:
//   effective friction = venue.friction * condition.frictionMul
//   effective curl     = venue.curl * condition.curlMul * stone.grip
//   effective scar     = venue.scar * condition.scarMul * stone.carve
//
// So the same delivery behaves very differently across the catalogue:
// a Feather on Crystal Cavern ice in a deep freeze bends like a
// banana and leaves almost no trace, while a Plough on the Last
// Sheet at melting noon ploughs a trench the next three stones will
// fall into whether they want to or not. That spread is the game:
// choosing a venue, a stone, and a line means choosing how much the
// sheet will remember, and whose memory it will serve.
//
// Venue design notes: the first sheet is the friendly default.
// Slick, curly sheets (Glass Lake, Summit Station, Crystal Cavern)
// reward draw weight and punish greed; heavy, deep-scarring sheets
// (Old Quarry, Peat Bog, Last Sheet) reward planning two stones
// ahead. Everything between mixes the two temptations.

// ---------------------------------------------------------------------
// VENUES — 24 sheets. friction is deceleration in m/s^2 (lower is
// slicker and stones run farther), curl scales how much a rotating
// stone bends, scar scales how deep grooves are carved, pebble is a
// 0..1 surface-roughness value used by the renderer.
// ---------------------------------------------------------------------

export const VENUES = [
  { id: 'home-sheet', name: 'The Home Sheet', place: 'Millbrook Curling Club',
    friction: 0.56, curl: 1.0, scar: 1.0, pebble: 0.45, tempC: -5,
    blurb: 'Honest club ice where every scar tells the truth and nobody is surprised.',
    palette: { ice: '#dceef5', deep: '#7fb3c8', line: '#c8433c', accent: '#2e6f8e' } },
  { id: 'glass-lake', name: 'Glass Lake', place: 'Lake Serein, high Alps',
    friction: 0.43, curl: 1.45, scar: 0.6, pebble: 0.08, tempC: -11,
    blurb: 'Black, wind-polished lake ice so slick that a whisper of weight runs through the house.',
    palette: { ice: '#e8f4f8', deep: '#4a7d99', line: '#d94f43', accent: '#1d4e63' } },
  { id: 'aurora-sheet', name: 'Aurora Sheet', place: 'Tromsø fjord, under the lights',
    friction: 0.48, curl: 1.3, scar: 0.8, pebble: 0.2, tempC: -14,
    blurb: 'Sea ice frozen under dancing green fire; stones bend like they are listening to something.',
    palette: { ice: '#dff2ec', deep: '#3f8f7a', line: '#e2604d', accent: '#57c785' } },
  { id: 'old-quarry', name: 'The Old Quarry', place: 'Granite quarry, Aberdeenshire',
    friction: 0.68, curl: 0.7, scar: 1.8, pebble: 0.85, tempC: -3,
    blurb: 'Rough, hungry ice over flooded stone — grooves here are trenches and they hold grudges.',
    palette: { ice: '#d5dde2', deep: '#5d707c', line: '#b83a32', accent: '#8a6d3b' } },
  { id: 'desert-dome', name: 'Desert Ice Dome', place: 'Sonoran glasshouse rink',
    friction: 0.52, curl: 0.85, scar: 1.4, pebble: 0.35, tempC: -2,
    blurb: 'Refrigerated ice beneath desert sun; the surface sweats, softens, and remembers everything.',
    palette: { ice: '#f2ecdc', deep: '#c8a86a', line: '#c8433c', accent: '#d97b36' } },
  { id: 'midnight-rink', name: 'Midnight Rink', place: 'Reykjavík harbour warehouse',
    friction: 0.5, curl: 1.2, scar: 1.1, pebble: 0.3, tempC: -7,
    blurb: 'A converted fish warehouse where the ice is fast, the lights are low, and the curl is sly.',
    palette: { ice: '#d9e6f2', deep: '#39597d', line: '#e2604d', accent: '#7fb3e0' } },
  { id: 'frozen-canal', name: 'Frozen Canal', place: 'Leiden, the old gracht',
    friction: 0.6, curl: 0.9, scar: 1.2, pebble: 0.55, tempC: -4,
    blurb: 'Canal ice between brick gables, bumpy with old skate cuts that nudge stones off line.',
    palette: { ice: '#e2eef0', deep: '#6d9494', line: '#c8433c', accent: '#a65a2e' } },
  { id: 'summit-station', name: 'Summit Station', place: 'Research hut, 3,400 m',
    friction: 0.46, curl: 1.55, scar: 0.7, pebble: 0.15, tempC: -18,
    blurb: 'Thin air, colder ice, outrageous curl — aim a full sheet wide and trust the bend.',
    palette: { ice: '#eef6fb', deep: '#6fa8c9', line: '#d94f43', accent: '#2b5f8a' } },
  { id: 'peat-bog', name: 'Peat Bog Sheet', place: 'Conemara winter bog',
    friction: 0.7, curl: 0.65, scar: 1.9, pebble: 0.9, tempC: -2,
    blurb: 'Dark, heavy ice that grabs every stone and keeps the groove like a signature in mud.',
    palette: { ice: '#d8d5c4', deep: '#6b6a4f', line: '#b83a32', accent: '#7a5c2e' } },
  { id: 'harbour-ice', name: 'Harbour Ice', place: 'Halifax outer harbour',
    friction: 0.55, curl: 1.05, scar: 1.0, pebble: 0.5, tempC: -6,
    blurb: 'Salt-kissed harbour ice with a tidal creak; fair, friendly, and faintly unpredictable.',
    palette: { ice: '#dceef5', deep: '#5d8aa8', line: '#c8433c', accent: '#e08a3c' } },
  { id: 'volcano-lake', name: 'Volcano Lake', place: 'Crater lake, Kamchatka',
    friction: 0.58, curl: 1.15, scar: 1.6, pebble: 0.4, tempC: -1,
    blurb: 'Geothermal warmth keeps this ice soft and carvable — scars form deep and fast here.',
    palette: { ice: '#e8e4da', deep: '#8a7a63', line: '#d94f43', accent: '#c65a2e' } },
  { id: 'cathedral', name: 'The Cathedral', place: 'Converted ice chapel, Québec',
    friction: 0.49, curl: 1.25, scar: 0.9, pebble: 0.25, tempC: -8,
    blurb: 'Stained-glass light on championship ice; every delivery echoes like a held note.',
    palette: { ice: '#e6eef7', deep: '#5a6fa8', line: '#c8433c', accent: '#8a5aa8' } },
  { id: 'steppe-wind', name: 'Steppe Wind Sheet', place: 'Open steppe, Kazakhstan',
    friction: 0.45, curl: 1.35, scar: 0.55, pebble: 0.12, tempC: -16,
    blurb: 'Wind-scoured to a mirror; grooves are shallow, so the ice forgives — but nothing stops.',
    palette: { ice: '#eaf3f6', deep: '#7d9db0', line: '#d94f43', accent: '#4a7d99' } },
  { id: 'sawmill-pond', name: 'Sawmill Pond', place: 'Mill pond, northern Ontario',
    friction: 0.63, curl: 0.8, scar: 1.5, pebble: 0.7, tempC: -9,
    blurb: 'Sawdust in the ice and old log booms at the edges; heavy going, deep memories.',
    palette: { ice: '#dfe8e2', deep: '#5f7d6a', line: '#b83a32', accent: '#a67c3c' } },
  { id: 'neon-alley', name: 'Neon Alley', place: 'Rooftop rink, Osaka',
    friction: 0.51, curl: 1.1, scar: 1.05, pebble: 0.32, tempC: -4,
    blurb: 'A rooftop sheet glowing pink and cyan, slick in the middle and grabby at the rails.',
    palette: { ice: '#e8e2f2', deep: '#7a5aa8', line: '#e2604d', accent: '#e05a9a' } },
  { id: 'glacier-tongue', name: 'Glacier Tongue', place: 'Outlet glacier, Patagonia',
    friction: 0.44, curl: 1.5, scar: 0.65, pebble: 0.18, tempC: -13,
    blurb: 'Blue glacier ice, ancient and glassy, where stones curl in long patient arcs.',
    palette: { ice: '#e2f2f7', deep: '#3c7d9e', line: '#d94f43', accent: '#2e9ec9' } },
  { id: 'village-green', name: 'Village Green', place: 'Flooded green, Cotswolds',
    friction: 0.66, curl: 0.75, scar: 1.3, pebble: 0.75, tempC: -3,
    blurb: 'A village green flooded each winter; charming, lumpy, and utterly without mercy.',
    palette: { ice: '#e4ecdd', deep: '#7d9470', line: '#b83a32', accent: '#5a7d3c' } },
  { id: 'salt-flat', name: 'Salt Flat Rink', place: 'Salar dome, Bolivia',
    friction: 0.54, curl: 0.95, scar: 1.25, pebble: 0.42, tempC: -5,
    blurb: 'White salt outside, white ice inside; the horizon vanishes and only the scars give bearings.',
    palette: { ice: '#f4f1e8', deep: '#b8ac8e', line: '#c8433c', accent: '#8a7a4a' } },
  { id: 'lighthouse', name: 'Lighthouse Sheet', place: 'Point Amour, Labrador',
    friction: 0.57, curl: 1.18, scar: 1.15, pebble: 0.48, tempC: -10,
    blurb: 'Ice laid in the lee of the lighthouse, swept by the beam every twelve seconds.',
    palette: { ice: '#ddeaf2', deep: '#4a6d8a', line: '#e2604d', accent: '#e8b84a' } },
  { id: 'bamboo-grove', name: 'Bamboo Grove Rink', place: 'Hokkaido bamboo valley',
    friction: 0.53, curl: 1.08, scar: 0.95, pebble: 0.38, tempC: -7,
    blurb: 'Sheltered, quiet ice where falling snow dusts the grooves and softens their bite.',
    palette: { ice: '#e6f0e4', deep: '#5f8a6a', line: '#c8433c', accent: '#3c7d5a' } },
  { id: 'iron-foundry', name: 'Iron Foundry', place: 'Disused foundry, Sheffield',
    friction: 0.61, curl: 0.88, scar: 1.7, pebble: 0.62, tempC: -4,
    blurb: 'Industrial ice poured over factory concrete; it scars like soft metal under a chisel.',
    palette: { ice: '#dde2e6', deep: '#5d6a73', line: '#b83a32', accent: '#c66a2e' } },
  { id: 'moonlit-marsh', name: 'Moonlit Marsh', place: 'Fenland marsh, East Anglia',
    friction: 0.59, curl: 1.0, scar: 1.45, pebble: 0.58, tempC: -5,
    blurb: 'Reed-fringed marsh ice that takes a groove eagerly and gives it back reluctantly.',
    palette: { ice: '#e0ead9', deep: '#6a7d5a', line: '#c8433c', accent: '#a8b84a' } },
  { id: 'crystal-cavern', name: 'Crystal Cavern', place: 'Ice cave, Vatnajökull',
    friction: 0.47, curl: 1.6, scar: 0.5, pebble: 0.05, tempC: -6,
    blurb: 'Inside a glacier cave the ice is flawless, the curl is absurd, and scars barely form.',
    palette: { ice: '#e8f6fb', deep: '#2e7da8', line: '#e2604d', accent: '#57c7e8' } },
  { id: 'last-sheet', name: 'The Last Sheet', place: 'Abandoned station, Antarctic coast',
    friction: 0.72, curl: 0.6, scar: 2.0, pebble: 1.0, tempC: -24,
    blurb: 'The heaviest, roughest ice on Earth; every stone ploughs a furrow it can never escape.',
    palette: { ice: '#d5e2ea', deep: '#3c556b', line: '#b83a32', accent: '#8ab8d9' } },
];

// ---------------------------------------------------------------------
// TEAMS — 12 rivals, roughly escalating in skill. scarSense is how
// well the AI reads existing grooves when choosing a line (0 = blind
// to them, 1 = plays the scars like a second sheet).
// ---------------------------------------------------------------------

export const TEAMS = [
  { id: 'millbrook-mice', name: 'Millbrook Mice', skip: 'Ada Pemble', color: '#8a9a5b', color2: '#e8e4d0', skill: 0.55, style: 'patient', scarSense: 0.15, blurb: 'Village regulars who draw politely and apologise to the ice.' },
  { id: 'harbour-gulls', name: 'Harbour Gulls', skip: 'Tomás Rey', color: '#e08a3c', color2: '#f4f1e8', skill: 0.6, style: 'draw', scarSense: 0.25, blurb: 'Cheerful harbour hands with a soft touch and loud opinions.' },
  { id: 'canal-foxes', name: 'Canal Foxes', skip: 'Sanne Verhoeven', color: '#c65a2e', color2: '#2e3a42', skill: 0.64, style: 'guard', scarSense: 0.35, blurb: 'They build walls of guards and dare you to thread the needle.' },
  { id: 'quarrymen', name: 'The Quarrymen', skip: 'Hamish Doyle', color: '#5d707c', color2: '#d5dde2', skill: 0.68, style: 'takeout', scarSense: 0.3, blurb: 'Granite arms, granite stones; if it sits in the house, it leaves.' },
  { id: 'neon-comets', name: 'Neon Comets', skip: 'Yuki Amamiya', color: '#e05a9a', color2: '#2b2b4a', skill: 0.71, style: 'aggressive', scarSense: 0.45, blurb: 'Rooftop show-offs who throw peel weight for the highlight reel.' },
  { id: 'steppe-wolves', name: 'Steppe Wolves', skip: 'Aigerim Nurlan', color: '#7d9db0', color2: '#1d2b33', skill: 0.74, style: 'draw', scarSense: 0.55, blurb: 'Patient hunters of the long curl; they let the ice do the work.' },
  { id: 'foundry-iron', name: 'Foundry Iron', skip: 'Bess Callaghan', color: '#8a4a2e', color2: '#e8c9a8', skill: 0.78, style: 'takeout', scarSense: 0.5, blurb: 'Ex-steelworkers who treat every end like a demolition shift.' },
  { id: 'aurora-owls', name: 'Aurora Owls', skip: 'Ingrid Solberg', color: '#57c785', color2: '#12333a', skill: 0.81, style: 'patient', scarSense: 0.7, blurb: 'Night-ice readers who seem to see grooves before they are carved.' },
  { id: 'desert-scorpions', name: 'Desert Scorpions', skip: 'Marisol Vega', color: '#d97b36', color2: '#4a2e14', skill: 0.84, style: 'chaos', scarSense: 0.6, blurb: 'Unpredictable dome-dwellers; no two ends are ever alike.' },
  { id: 'cathedral-choir', name: 'Cathedral Choir', skip: 'Étienne Marchand', color: '#5a6fa8', color2: '#e6eef7', skill: 0.88, style: 'guard', scarSense: 0.8, blurb: 'Championship tacticians who compose ends like four-part harmony.' },
  { id: 'glacier-kings', name: 'Glacier Kings', skip: 'Ragnar Eide', color: '#2e9ec9', color2: '#0f2e42', skill: 0.92, style: 'aggressive', scarSense: 0.88, blurb: 'Blue-ice royalty; they ride old scars into the button like rails.' },
  { id: 'last-sheet-ghosts', name: 'Ghosts of the Last Sheet', skip: 'The Old Skip', color: '#d5e2ea', color2: '#1a2733', skill: 0.97, style: 'chaos', scarSense: 1.0, blurb: 'Nobody remembers signing them up. The ice, however, remembers them.' },
];

// ---------------------------------------------------------------------
// STONE_TYPES — 6 stones the player picks from before a match.
// mass scales momentum in collisions, grip scales curl, carve scales
// how deep a groove the stone leaves behind.
// ---------------------------------------------------------------------

export const STONE_TYPES = [
  { id: 'club-standard', name: 'Club Standard', mass: 1.0, grip: 1.0, carve: 1.0, color: '#c8433c', blurb: 'The honest house stone. Does everything adequately, betrays you never.' },
  { id: 'feather', name: 'The Feather', mass: 0.9, grip: 1.25, carve: 0.6, color: '#7fb3e0', blurb: 'Light and eager to bend; barely scratches the ice, so it stays free of old scars.' },
  { id: 'plough', name: 'The Plough', mass: 1.12, grip: 0.8, carve: 1.6, color: '#8a6d3b', blurb: 'A heavy brute that furrows deep rails for your next stones to follow.' },
  { id: 'needle', name: 'The Needle', mass: 0.95, grip: 1.4, carve: 0.85, color: '#57c785', blurb: 'Whippy and precise, built for impossible curls around a wall of guards.' },
  { id: 'anvil', name: 'The Anvil', mass: 1.15, grip: 0.7, carve: 1.25, color: '#3c4a57', blurb: 'Maximum mass for takeouts; what it hits, leaves. What it carves, stays.' },
  { id: 'ghost', name: 'The Ghost', mass: 0.92, grip: 1.1, carve: 0.5, color: '#e8e4f2', blurb: 'Polished to a whisper — glides over scars that trap every other stone.' },
];

// ---------------------------------------------------------------------
// CONDITIONS — 8 ice conditions layered over a venue. The three
// multipliers compose with the venue values before a match starts.
// ---------------------------------------------------------------------

export const CONDITIONS = [
  { id: 'fresh-pebble', name: 'Fresh Pebble', frictionMul: 1.05, curlMul: 1.0, scarMul: 0.9, blurb: 'Newly pebbled and honest; stones ride high and grooves stay shallow.' },
  { id: 'melting-noon', name: 'Melting Noon', frictionMul: 1.18, curlMul: 0.85, scarMul: 1.5, blurb: 'Sun-softened surface that grabs, slows, and scars at the slightest touch.' },
  { id: 'deep-freeze', name: 'Deep Freeze', frictionMul: 0.88, curlMul: 1.15, scarMul: 0.7, blurb: 'Bitter cold makes the sheet fast and hard; curl blooms, grooves barely form.' },
  { id: 'frost-dust', name: 'Frost Dust', frictionMul: 1.12, curlMul: 0.9, scarMul: 0.8, blurb: 'A bloom of hoar frost dulls the first stones until traffic clears a path.' },
  { id: 'swept-clean', name: 'Swept Clean', frictionMul: 0.94, curlMul: 1.05, scarMul: 1.0, blurb: 'Brushed to a shine before the end; quick ice, true lines.' },
  { id: 'old-scars', name: 'Old Scars', frictionMul: 1.0, curlMul: 1.0, scarMul: 1.35, blurb: 'A sheet late in the bonspiel, already cross-hatched with other people\'s mistakes.' },
  { id: 'humid-evening', name: 'Humid Evening', frictionMul: 1.08, curlMul: 0.95, scarMul: 1.2, blurb: 'Damp air lays a film on the ice; stones drag and carve deeper than expected.' },
  { id: 'championship', name: 'Championship Ice', frictionMul: 0.92, curlMul: 1.2, scarMul: 0.85, blurb: 'Prepared by a master ice-maker: fast, swingy, and fair to the brave.' },
];

// ---------------------------------------------------------------------
// CHALLENGES — 60 preset ends.
//
// Twelve hand-built archetypes (a guarded button, a scarred draw path,
// a takeout puzzle, and so on) are varied across five tiers: the
// setup is mirrored across the centre line on odd tiers, shifted a
// little along and across the sheet, the venue rotates, preset
// grooves deepen, and the goal tightens. Mirroring and uniform
// shifting preserve every stone-to-stone distance, so a legal,
// solvable archetype stays legal and solvable in all five tiers —
// it just asks for a different line on different ice.
//
// Preset stones: team 0 is the player's colour, team 1 the rival's.
// All sit in or near the house (x 34.4..40.1, |z| <= 2.2) with at
// least 0.35 m between centres. Scars are line segments with a depth
// multiplier; a stone crossing one feels the groove.
// ---------------------------------------------------------------------

const P = 0; // player's preset stones
const R = 1; // rival's preset stones

// Each archetype: name, goal type, base need, throws allowed, the
// stones already on the sheet, preset grooves, and a hint. Goal
// "need" means: score/count = points or stones required, button =
// metres from the button you must finish within, remove = rival
// stones to clear from the house, guard = guards to leave in front.
const ARCHETYPES = [
  { name: 'First Scar', type: 'button', need: 0.8, throws: 1,
    stones: [{ team: R, x: 38.7, z: 0.8 }],
    scars: [{ x1: 34.5, z1: -0.4, x2: 37.6, z2: -0.1, depth: 0.7 }],
    hint: 'The old groove bends toward the button. Ride it, or fight it — but notice it.' },
  { name: 'Two for the House', type: 'score', need: 2, throws: 2,
    stones: [{ team: R, x: 38.4, z: -0.6 }, { team: P, x: 37.5, z: 0.9 }],
    scars: [],
    hint: 'You already lie one. Draw a second inside their stone and the end is yours.' },
  { name: 'Clear the Button', type: 'remove', need: 1, throws: 2,
    stones: [{ team: R, x: 38.0, z: 0.0 }, { team: R, x: 38.8, z: 0.9 }],
    scars: [{ x1: 35.0, z1: 0.3, x2: 37.4, z2: 0.1, depth: 0.8 }],
    hint: 'Their stone sits dead on the button. Peel weight, straight at it.' },
  { name: 'Behind the Wall', type: 'button', need: 0.7, throws: 2,
    stones: [{ team: R, x: 36.2, z: 0.2 }, { team: R, x: 36.6, z: -0.7 }, { team: R, x: 38.3, z: 0.4 }],
    scars: [{ x1: 34.6, z1: 1.1, x2: 37.2, z2: 0.7, depth: 0.9 }],
    hint: 'Two guards block the direct line. Curl around them, or follow the scar past the wall.' },
  { name: 'Build the Fort', type: 'guard', need: 2, throws: 3,
    stones: [{ team: P, x: 38.1, z: -0.2 }, { team: R, x: 38.9, z: 0.7 }],
    scars: [],
    hint: 'You lie shot. Leave two guards in front of the house and make them come to you.' },
  { name: 'The Groove Trap', type: 'score', need: 1, throws: 2,
    stones: [{ team: R, x: 37.8, z: 0.5 }, { team: R, x: 38.6, z: -0.5 }],
    scars: [{ x1: 34.4, z1: 0.0, x2: 37.8, z2: 0.0, depth: 1.4 },
            { x1: 37.8, z1: 0.0, x2: 39.6, z2: 1.2, depth: 1.2 }],
    hint: 'A deep centre groove funnels stones away to the wing. Cross it with pace, or not at all.' },
  { name: 'Count Three', type: 'count', need: 3, throws: 3,
    stones: [{ team: P, x: 37.9, z: 0.6 }, { team: R, x: 38.8, z: -0.8 }],
    scars: [{ x1: 35.2, z1: -0.9, x2: 37.5, z2: -0.5, depth: 0.6 }],
    hint: 'Finish with three of yours counting in the house. Their stone is far — keep it that way.' },
  { name: 'Double Trouble', type: 'remove', need: 2, throws: 3,
    stones: [{ team: R, x: 37.7, z: -0.3 }, { team: R, x: 38.5, z: 0.4 }, { team: P, x: 39.2, z: -0.9 }],
    scars: [{ x1: 34.8, z1: -0.6, x2: 37.2, z2: -0.35, depth: 1.0 }],
    hint: 'Two rival stones, one inviting angle. A firm hit can send both packing.' },
  { name: 'Frozen Rails', type: 'button', need: 0.6, throws: 2,
    stones: [{ team: R, x: 38.5, z: -0.9 }, { team: R, x: 36.9, z: 1.0 }],
    scars: [{ x1: 34.4, z1: 0.55, x2: 37.9, z2: 0.18, depth: 1.3 },
            { x1: 34.4, z1: -0.55, x2: 37.9, z2: -0.18, depth: 1.3 }],
    hint: 'Twin grooves converge on the button like rails. Drop into one and let it steer.' },
  { name: 'Steal the End', type: 'score', need: 1, throws: 1,
    stones: [{ team: R, x: 37.6, z: 0.3 }, { team: R, x: 38.4, z: -0.4 }, { team: P, x: 36.8, z: -1.0 }],
    scars: [{ x1: 35.0, z1: 0.9, x2: 37.4, z2: 0.5, depth: 0.8 }],
    hint: 'One stone, two of theirs counting. A delicate tap-and-roll steals the end.' },
  { name: 'The Long Scar', type: 'count', need: 2, throws: 2,
    stones: [{ team: R, x: 38.2, z: 0.9 }, { team: P, x: 37.4, z: -0.7 }],
    scars: [{ x1: 34.4, z1: -1.3, x2: 38.0, z2: -0.6, depth: 1.1 },
            { x1: 35.4, z1: 1.4, x2: 37.8, z2: 0.9, depth: 0.7 },
            { x1: 36.2, z1: 0.1, x2: 39.4, z2: 0.2, depth: 0.9 }],
    hint: 'Scars everywhere. The long one leads home — if you dare to trust it.' },
  { name: 'Last Stone Drama', type: 'score', need: 2, throws: 2,
    stones: [{ team: R, x: 38.1, z: 0.1 }, { team: R, x: 37.5, z: -0.8 },
             { team: P, x: 38.9, z: 0.8 }, { team: P, x: 36.9, z: 1.1 }],
    scars: [{ x1: 34.6, z1: -0.2, x2: 37.3, z2: -0.05, depth: 1.0 },
            { x1: 34.9, z1: 0.8, x2: 37.0, z2: 0.6, depth: 0.8 }],
    hint: 'Four stones down, everything to play for. Score two and the sheet is yours.' },
];

// Tier flavour: each pass through the archetypes reads the ice anew.
const TIER_NAMES = ['', ' — Second Reading', ' — Mirrored Ice', ' — Deeper Scars', ' — The Sheet Remembers'];
const TIER_NOTES = [
  '',
  ' The setup is mirrored — your old line will not work.',
  ' The grooves run deeper this time.',
  ' A sterner venue and a tighter goal.',
  ' Everything the ice has learned, it uses against you.',
];

// Tighten the goal as tiers rise, but keep every end honestly
// solvable: button targets shrink toward 0.35 m, counting goals grow
// by at most one, and removals/guards never exceed the stones thrown.
function tierNeed(base, tier) {
  if (base.type === 'button') return Math.max(0.35, +(base.need - tier * 0.09).toFixed(2));
  if (base.type === 'score') {
    return Math.min(base.need + (tier >= 3 ? 1 : 0), base.throws);
  }
  if (base.type === 'count') {
    // A preset stone of yours may already be counting, so this goal
    // may legitimately ask for one more than you throw.
    return Math.min(base.need + (tier >= 3 ? 1 : 0), base.throws + 1);
  }
  return Math.min(base.need + (tier >= 4 ? 1 : 0), base.throws);
}

function goalText(type, need, throws) {
  const stones = throws === 1 ? '1 stone' : `${throws} stones`;
  switch (type) {
    case 'score': return `Score ${need} with ${stones}`;
    case 'button': return `Stop within ${need} m of the button with ${stones}`;
    case 'remove': return `Remove ${need} rival stone${need === 1 ? '' : 's'} from the house with ${stones}`;
    case 'guard': return `Leave ${need} guard${need === 1 ? '' : 's'} in front of the house with ${stones}`;
    case 'count': return `Finish with ${need} of your stones counting, using ${stones}`;
    default: return `Complete the end with ${stones}`;
  }
}

function buildChallenges() {
  const out = [];
  for (let i = 0; i < 60; i++) {
    const base = ARCHETYPES[i % ARCHETYPES.length];
    const tier = Math.floor(i / ARCHETYPES.length); // 0..4
    const mirror = tier % 2 === 1 ? -1 : 1;         // flip across centre line
    const dx = (tier - 2) * 0.16;                   // nudge along the sheet
    const dz = ((tier % 3) - 1) * 0.14;             // nudge across it
    const depthMul = 0.8 + tier * 0.18;             // grooves deepen per tier
    const need = tierNeed(base, tier);

    out.push({
      id: `challenge-${String(i + 1).padStart(2, '0')}`,
      name: base.name + TIER_NAMES[tier],
      // Rotate venues so consecutive challenges feel like different
      // ice, and later tiers drift toward the harsher sheets.
      venue: (i * 7 + tier * 11) % VENUES.length,
      goal: { type: base.type, need, text: goalText(base.type, need, base.throws) },
      stones: base.stones.map((s) => ({
        team: s.team,
        x: +(s.x + dx).toFixed(2),
        z: +(s.z * mirror + dz).toFixed(2),
      })),
      scars: base.scars.map((g) => ({
        x1: +(g.x1 + dx).toFixed(2), z1: +(g.z1 * mirror + dz).toFixed(2),
        x2: +(g.x2 + dx).toFixed(2), z2: +(g.z2 * mirror + dz).toFixed(2),
        depth: +(g.depth * depthMul).toFixed(2),
      })),
      throws: base.throws,
      hint: base.hint + TIER_NOTES[tier],
    });
  }
  return out;
}

export const CHALLENGES = buildChallenges();

// ---------------------------------------------------------------------
// Lookups — fall back to the first entry so a stale save id can
// never crash a menu.
// ---------------------------------------------------------------------

export function venueById(id) {
  return VENUES.find((v) => v.id === id) || VENUES[0];
}

export function teamById(id) {
  return TEAMS.find((t) => t.id === id) || TEAMS[0];
}
