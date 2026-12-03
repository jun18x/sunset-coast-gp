// Items: glowing orbs on the road grant one random item to whoever drives through them.
// Four original items, four distinct effects — Nitro Burst (a boost), Oil Slick (a trap
// dropped behind), Seeker Orb (a homing shot at the racer ahead) and Bubble Shield
// (protection that spends itself blocking one hit). The player fires with Space or the
// on-screen button; the rivals run a small item AI of their own, so the field trades
// boosts, slicks and seekers all race long. Everything here is driven by the race's own
// seeded random stream and the fixed step, so a seed's race is reproducible.
import {
  ITEM_BOOST_TIME, ITEM_SHIELD_TIME, MAX_SPEED, SEGMENT_LENGTH, SPIN_TIME,
} from './config.js';
import { createRandom } from './random.js';
import { FORK_LEFT_LANE, FORK_RIGHT_LANE } from './config.js';

export const ITEM_INFO = {
  nitro: { name: 'NITRO BURST', color: '#ffb03a' },
  slick: { name: 'OIL SLICK', color: '#9a8cff' },
  seeker: { name: 'SEEKER ORB', color: '#5cd6ff' },
  shield: { name: 'BUBBLE SHIELD', color: '#7af0c8' },
};
export const ITEM_KINDS = Object.keys(ITEM_INFO);

/** A racer's lateral position in road units: the player steers with x, rivals with offset. */
export function laneOf(race, racer) {
  return racer === race.player ? racer.x : racer.offset;
}

/** 1 plus the racers ahead of this one — the live position of any car, not just the player's. */
export function positionOf(race, racer) {
  let position = 1;
  if (racer !== race.player && race.player.progress > racer.progress) position += 1;
  for (const rival of race.rivals) {
    if (rival !== racer && rival.progress > racer.progress) position += 1;
  }
  return position;
}

/**
 * The item state of a fresh race: the pickup orbs placed on the track, plus the live
 * slicks and seeker orbs (both empty until someone fires). `next` is the race's seeded
 * stream, used for the orbs' lateral jitter.
 */
export function createItemState(track, seed, next) {
  const pickups = [];
  const bySegment = new Map();
  const addOrb = (segmentIndex, offset) => {
    const orb = { segment: segmentIndex, offset, active: true, respawnAt: 0 };
    pickups.push(orb);
    if (!bySegment.has(segmentIndex)) bySegment.set(segmentIndex, []);
    bySegment.get(segmentIndex).push(orb);
  };
  // A row of orbs roughly every 44 segments, three across the road — and inside the
  // fork's split, one in each lane, so both routes carry their own reward.
  for (let index = 24; index < track.totalSegments - 6; index += 44) {
    const segment = track.segments[index];
    if (segment.fork === 'split') {
      addOrb(index, FORK_LEFT_LANE);
      addOrb(index, FORK_RIGHT_LANE);
    } else {
      addOrb(index, -0.55 + next() * 0.08);
      addOrb(index, 0.02 + next() * 0.08);
      addOrb(index, 0.58 + next() * 0.08);
    }
  }
  // One more row on the fork's approach, so a driver usually arrives at the split armed.
  if (track.fork) {
    const index = Math.max(12, track.fork.start - 16);
    addOrb(index, -0.5);
    addOrb(index, 0.1);
    addOrb(index, 0.62);
  }
  return {
    pickups,
    bySegment,
    slicks: [],
    orbs: [],
    random: createRandom((seed ^ 0x9e3779b9) >>> 0),
  };
}

function setBanner(race, text) {
  race.banner = text;
  race.bannerT = 1.7;
}

/**
 * Deal a random item, weighted the way a race position deserves: the leaders draw
 * shields and slicks to defend with, the tail draws nitros and seekers to attack with.
 */
export function grantItem(race, racer) {
  const position = positionOf(race, racer);
  const roll = race.items.random();
  let kind;
  if (position <= 2) {
    kind = roll < 0.3 ? 'shield' : roll < 0.58 ? 'slick' : roll < 0.8 ? 'nitro' : 'seeker';
  } else if (position <= 5) {
    kind = ITEM_KINDS[Math.floor(roll * ITEM_KINDS.length)];
  } else {
    kind = roll < 0.34 ? 'nitro' : roll < 0.64 ? 'seeker' : roll < 0.84 ? 'shield' : 'slick';
  }
  racer.item = kind;
  racer.itemAge = 0;
  if (racer === race.player) setBanner(race, `GOT ${ITEM_INFO[kind].name}!`);
  return kind;
}

/** Fire the held item. Returns true when there was one to fire. */
export function useItem(race, racer) {
  if (!racer.item) return false;
  const kind = racer.item;
  racer.item = null;
  racer.itemAge = 0;
  const isPlayer = racer === race.player;
  if (kind === 'nitro') {
    racer.boost = ITEM_BOOST_TIME;
    if (isPlayer) setBanner(race, 'NITRO BURST!');
  } else if (kind === 'shield') {
    racer.shield = ITEM_SHIELD_TIME;
    if (isPlayer) setBanner(race, 'BUBBLE SHIELD UP!');
  } else if (kind === 'slick') {
    race.items.slicks.push({
      progress: racer.progress - SEGMENT_LENGTH * 0.7,
      offset: laneOf(race, racer),
      owner: racer,
      born: race.raceTime,
    });
    if (isPlayer) setBanner(race, 'OIL SLICK DROPPED!');
  } else if (kind === 'seeker') {
    race.items.orbs.push({
      progress: racer.progress + SEGMENT_LENGTH * 1.1,
      offset: laneOf(race, racer),
      owner: racer,
      life: 4.5,
    });
    if (isPlayer) setBanner(race, 'SEEKER ORB AWAY!');
  }
  return true;
}

/**
 * Land a hit on a racer: a raised shield spends itself and blocks it, otherwise the
 * racer spins — speed cut hard, control gone for SPIN_TIME seconds.
 */
function hitRacer(race, racer) {
  if (racer.shield > 0) {
    racer.shield = 0;
    if (racer === race.player) setBanner(race, 'SHIELD BLOCKED IT!');
    return;
  }
  if (racer.spin > 0) return;
  racer.spin = SPIN_TIME;
  racer.speed *= 0.35;
  if (racer === race.player) setBanner(race, 'SPUN OUT!');
}

/** Every racer, player first, for the loops that treat the field alike. */
function field(race) {
  return [race.player, ...race.rivals];
}

/**
 * The per-step item simulation: effect timers, pickup grants, slick and seeker
 * collisions, seeker homing, and the rivals' item AI. Called once per fixed step
 * while the race is running.
 */
export function updateItems(race, dt) {
  const items = race.items;
  const racers = field(race);

  for (const racer of racers) {
    racer.boost = Math.max(0, racer.boost - dt);
    racer.shield = Math.max(0, racer.shield - dt);
    racer.spin = Math.max(0, racer.spin - dt);
    if (racer.item) racer.itemAge += dt;
  }

  // Pickup orbs: respawn on their timer, and grant to a passing racer who holds nothing.
  for (const orb of items.pickups) {
    if (!orb.active && race.raceTime >= orb.respawnAt) orb.active = true;
  }
  for (const racer of racers) {
    if (racer.item || racer.spin > 0) continue;
    const segmentIndex = ((Math.floor(racer.progress / SEGMENT_LENGTH) % race.track.totalSegments)
      + race.track.totalSegments) % race.track.totalSegments;
    const row = items.bySegment.get(segmentIndex);
    if (!row) continue;
    for (const orb of row) {
      if (orb.active && Math.abs(laneOf(race, racer) - orb.offset) < 0.42) {
        orb.active = false;
        orb.respawnAt = race.raceTime + 8;
        grantItem(race, racer);
        break;
      }
    }
  }

  // Slicks: a dark patch that spins whoever runs over it, owner included once it has
  // settled — only the first second is safe for the car that dropped it.
  items.slicks = items.slicks.filter((slick) => race.raceTime - slick.born < 25);
  for (let i = items.slicks.length - 1; i >= 0; i -= 1) {
    const slick = items.slicks[i];
    for (const racer of racers) {
      if (racer === slick.owner && race.raceTime - slick.born < 1) continue;
      const dz = racer.progress - slick.progress;
      if (Math.abs(dz) < SEGMENT_LENGTH * 0.5 && Math.abs(laneOf(race, racer) - slick.offset) < 0.38) {
        hitRacer(race, racer);
        items.slicks.splice(i, 1);
        break;
      }
    }
  }

  // Seeker orbs: fast light that homes on the nearest racer ahead of it and spins
  // them on contact; it fizzles when its life runs out.
  for (let i = items.orbs.length - 1; i >= 0; i -= 1) {
    const orb = items.orbs[i];
    orb.life -= dt;
    let target = null;
    let best = Infinity;
    for (const racer of racers) {
      if (racer === orb.owner) continue;
      const dz = racer.progress - orb.progress;
      if (dz > -SEGMENT_LENGTH * 0.5 && dz < best) {
        best = dz;
        target = racer;
      }
    }
    if (target) {
      const want = laneOf(race, target);
      const steer = Math.max(-2.4 * dt, Math.min(2.4 * dt, want - orb.offset));
      orb.offset += steer;
      const dz = target.progress - orb.progress;
      if (Math.abs(dz) < SEGMENT_LENGTH * 0.55 && Math.abs(orb.offset - laneOf(race, target)) < 0.42) {
        hitRacer(race, target);
        items.orbs.splice(i, 1);
        continue;
      }
    }
    orb.progress += MAX_SPEED * 1.32 * dt;
    if (orb.life <= 0) items.orbs.splice(i, 1);
  }

  updateRivalItemAI(race, dt);
}

/**
 * The rivals' item judgement, kept simple and characterful: nitro on a straight,
 * a slick when someone is breathing down their neck, a seeker when there is prey
 * in range, a shield almost at once — and nothing hoarded forever.
 */
function updateRivalItemAI(race, dt) {
  void dt;
  for (const rival of race.rivals) {
    if (!rival.item || rival.spin > 0) continue;
    const segment = race.track.segments[
      ((Math.floor(rival.progress / SEGMENT_LENGTH) % race.track.totalSegments)
        + race.track.totalSegments) % race.track.totalSegments];
    let ahead = Infinity;
    let behind = Infinity;
    for (const other of field(race)) {
      if (other === rival) continue;
      const dz = other.progress - rival.progress;
      if (dz > 0 && dz < ahead) ahead = dz;
      if (dz < 0 && -dz < behind) behind = -dz;
    }
    let use = false;
    if (rival.item === 'nitro') use = Math.abs(segment.curve) <= 1 && rival.itemAge > 1.2;
    else if (rival.item === 'slick') use = behind < SEGMENT_LENGTH * 2.5 && rival.itemAge > 0.8;
    else if (rival.item === 'seeker') use = ahead < SEGMENT_LENGTH * 14 && rival.itemAge > 1;
    else if (rival.item === 'shield') use = rival.itemAge > 0.6;
    if (!use && rival.itemAge > 8) use = rival.item === 'nitro' || rival.item === 'shield';
    if (use) useItem(race, rival);
  }
}
