// The race itself: one state object and the fixed-step update that moves it. Phases run
// countdown -> racing -> finished. The player and every rival carry an unbounded total
// distance (progress), so laps, positions and the finish all fall out of comparing
// progress against the lap length; the track position is progress modulo the lap.
// Items and the fork both live here at the physics level: the fork widens the road
// around a solid median and bends each lane differently, and the item simulation
// (items.js) ticks once per step alongside the collisions.
import {
  ACCEL, BRAKE, CENTRIFUGAL, COAST_DECEL, COUNTDOWN_SECONDS,
  FORK_LEFT_CURVE_FACTOR, FORK_MEDIAN_LEFT, FORK_MEDIAN_RIGHT, FORK_RIGHT_CURVE_FACTOR,
  ITEM_BOOST_FACTOR, MAX_SPEED, OFFROAD_DECEL, OFFROAD_LIMIT, PLAYER_COLOR, RIVAL_NAMES,
  SEGMENT_LENGTH, STEER_RATE, TOTAL_LAPS,
} from './config.js';
import { createRandom } from './random.js';
import { buildTrack, findSegment } from './track.js';
import { createRivals, updateRivals } from './cars.js';
import { createItemState, updateItems, useItem } from './items.js';

/**
 * A fresh race on the grid. The player starts on the line (progress 0) with the field
 * ahead; `seed` deals the rivals, the scenery and the item orbs.
 */
export function createRace(seed) {
  const next = createRandom(seed);
  const track = buildTrack(next);
  const race = {
    track,
    rivals: createRivals(next, track),
    items: null, // set just below, once the race object exists to close over
    phase: 'countdown',
    countdown: COUNTDOWN_SECONDS,
    raceTime: 0,
    player: {
      x: 0, speed: 0, progress: 0, steerVisual: 0,
      item: null, itemAge: 0, spin: 0, boost: 0, shield: 0,
    },
    lap: 1,
    lapStart: 0,
    lapTimes: [],
    lastLapTime: null,
    bestLapTime: null,
    finalTime: null,
    finishPosition: null,
    offroad: false,
    bumped: 0,
    banner: null,
    bannerT: 0,
  };
  race.items = createItemState(track, seed, next);
  return race;
}

/** The player's current lap, 1-based, capped at the race distance. */
export function currentLap(race) {
  return Math.min(TOTAL_LAPS, Math.floor(race.player.progress / race.track.length) + 1);
}

/** The player's live position: 1 plus the rivals whose progress is greater. */
export function livePosition(race) {
  let position = 1;
  for (const rival of race.rivals) if (rival.progress > race.player.progress) position += 1;
  return position;
}

/**
 * The whole field in race order, best first: [{ name, color, progress, player }].
 * The standings panel and the results both read from this one ordering.
 */
export function standings(race) {
  const rows = [{
    name: 'YOU', color: PLAYER_COLOR, progress: race.player.progress, player: true,
  }];
  race.rivals.forEach((rival, index) => {
    rows.push({
      name: RIVAL_NAMES[index], color: rival.color, progress: rival.progress, player: false,
    });
  });
  rows.sort((a, b) => b.progress - a.progress);
  return rows;
}

/** The segment the player is on, and how far through the lap they are (0..1). */
export function playerSegment(race) {
  return findSegment(race.track, race.player.progress);
}

function recordLap(race) {
  const lapTime = race.raceTime - race.lapStart;
  race.lapTimes.push(lapTime);
  race.lastLapTime = lapTime;
  if (race.bestLapTime === null || lapTime < race.bestLapTime) race.bestLapTime = lapTime;
  race.lapStart = race.raceTime;
}

function finishRace(race) {
  recordLap(race);
  race.phase = 'finished';
  race.finalTime = race.raceTime;
  race.finishPosition = livePosition(race);
}

/**
 * Advance the race one fixed step. input is { steer: -1..1, accel, brake, useItem }.
 * Returns nothing; read the state to draw it.
 */
export function updateRace(race, dt, input) {
  const player = race.player;
  player.steerVisual += ((input.steer ?? 0) - player.steerVisual) * Math.min(1, dt * 8);
  race.bannerT = Math.max(0, race.bannerT - dt);

  if (race.phase === 'countdown') {
    race.countdown -= dt;
    if (race.countdown <= 0) {
      race.countdown = 0;
      race.phase = 'racing';
      race.lapStart = 0;
    }
    return;
  }
  if (race.phase === 'finished') {
    // Roll to a stop beyond the line while the results come up, easing back to the middle.
    player.speed = Math.max(0, player.speed + COAST_DECEL * dt * 2);
    player.progress += player.speed * dt;
    player.x -= Math.sign(player.x) * Math.min(Math.abs(player.x), 0.55 * dt);
    updateRivals(race.rivals, race.track, player.progress, race.raceTime, dt);
    return;
  }

  race.raceTime += dt;
  const segment = playerSegment(race);
  const roadHalf = segment.width ?? 1;

  // Item first: firing is instant, and a fresh boost or shield shapes this very step.
  if (input.useItem) useItem(race, player);

  const spinning = player.spin > 0;
  const maxSpeed = MAX_SPEED * (player.boost > 0 ? ITEM_BOOST_FACTOR : 1);
  const speedPercent = player.speed / MAX_SPEED;

  // Steering bites harder at speed; the road's curve throws the car outward, with a
  // force that grows with the square of speed, so fast corners demand a lift or a brake.
  // Inside the fork the lanes bend differently: the shore lane runs straighter, the
  // hill lane winds harder. A spinning car barely steers at all.
  let curveFactor = 1;
  if (segment.fork === 'split') {
    curveFactor = player.x < (FORK_MEDIAN_LEFT + FORK_MEDIAN_RIGHT) / 2
      ? FORK_LEFT_CURVE_FACTOR : FORK_RIGHT_CURVE_FACTOR;
  }
  const steerAuthority = spinning ? 0.22 : 1;
  player.x += (input.steer ?? 0) * STEER_RATE * dt * (0.3 + 0.7 * speedPercent) * steerAuthority;
  player.x -= segment.curve * curveFactor * speedPercent * speedPercent * CENTRIFUGAL * dt * 2;
  if (spinning) player.x += Math.sin(race.raceTime * 26) * 0.5 * dt;
  player.x = Math.max(-2.6, Math.min(2.6, player.x));

  // The fork's median island is solid: scrape along it and lose speed rather than
  // passing through.
  if (segment.fork === 'split') {
    const halfCar = 0.22;
    if (player.x + halfCar > FORK_MEDIAN_LEFT && player.x - halfCar < FORK_MEDIAN_RIGHT) {
      player.x = player.x < (FORK_MEDIAN_LEFT + FORK_MEDIAN_RIGHT) / 2
        ? FORK_MEDIAN_LEFT - halfCar
        : FORK_MEDIAN_RIGHT + halfCar;
      player.speed = Math.max(0, player.speed - MAX_SPEED * 0.3 * dt);
      race.bumped = 4;
    }
  }

  race.offroad = Math.abs(player.x) > roadHalf;
  if (spinning) {
    // A spin kills the speed and the throttle with it; gather up and roll on.
    player.speed = Math.max(MAX_SPEED * 0.14, player.speed - MAX_SPEED * 1.4 * dt);
  } else {
    if (input.accel) player.speed += ACCEL * (player.boost > 0 ? 1.45 : 1) * dt;
    else if (input.brake) player.speed += BRAKE * dt;
    else player.speed += COAST_DECEL * dt;
    if (race.offroad && player.speed > OFFROAD_LIMIT) player.speed += OFFROAD_DECEL * dt;
    if (player.speed > maxSpeed) {
      // Over the cap (a boost just ended, say): bleed back down instead of snapping.
      player.speed = Math.max(maxSpeed, player.speed + COAST_DECEL * 2 * dt);
    } else {
      player.speed = Math.max(0, Math.min(maxSpeed, player.speed));
    }
  }

  player.progress += player.speed * dt;
  updateRivals(race.rivals, race.track, player.progress, race.raceTime, dt);
  collide(race);
  updateItems(race, dt);

  const lapIndex = Math.floor(player.progress / race.track.length);
  if (lapIndex >= TOTAL_LAPS) finishRace(race);
  else if (lapIndex + 1 > race.lap) {
    recordLap(race);
    race.lap = lapIndex + 1;
  }
}

/** Bumps: running into the car ahead caps the player's speed and nudges them aside. */
function collide(race) {
  const player = race.player;
  race.bumped = Math.max(0, race.bumped - 1);
  for (const rival of race.rivals) {
    const dz = rival.progress - player.progress;
    if (dz <= 0 || dz > SEGMENT_LENGTH * 0.95) continue;
    const dx = rival.offset - player.x;
    if (Math.abs(dx) > 0.44) continue;
    if (player.speed > rival.speed) {
      player.speed = rival.speed;
      player.x -= Math.sign(dx || (player.x <= rival.offset ? 1 : -1)) * 0.04;
      race.bumped = 6;
    }
  }
  // A rival running up behind the player checks up instead of passing through.
  for (const rival of race.rivals) {
    const dz = player.progress - rival.progress;
    if (dz > 0 && dz < SEGMENT_LENGTH * 0.95 && Math.abs(rival.offset - player.x) < 0.44 && rival.speed > player.speed) {
      rival.speed = player.speed;
    }
  }
}

/** Seconds formatted as m:ss.mmm for the HUD and the results table. */
export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.---';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.floor(rest);
  const millis = Math.floor((rest - whole) * 1000);
  return `${minutes}:${String(whole).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}
