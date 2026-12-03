// The screenshot scenes behind ?shot=start|play|end. Each one runs the real race forward
// from a fresh grid with a simple autopilot at the wheel (hold a line into the curves,
// step aside for traffic, lift for the hairpin, fire items once held, pick a lane at
// the fork), in fixed steps, so the frame is what a real race looks like at that moment
// and the same seed always gives the same frame.
import { MAX_SPEED, SEGMENT_LENGTH, STEP } from './config.js';
import { createRace, updateRace } from './race.js';
import { findSegment } from './track.js';
import { FORK_LEFT_LANE, FORK_RIGHT_LANE } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** One frame of autopilot judgement: where to aim, and whether to brake for traffic. */
function autopilotInput(race) {
  const { track, player } = race;
  const segment = findSegment(track, player.progress);
  const lookAhead = findSegment(track, player.progress + player.speed * 0.8 + SEGMENT_LENGTH * 2);
  let target = clamp(lookAhead.curve * 0.13, -0.6, 0.6);
  // Through the fork the autopilot takes the shore lane: aim at its centre from the
  // approach on, so the staged frames show the split being used.
  if (segment.fork) target = FORK_LEFT_LANE;
  else if (lookAhead.fork === 'approach') target = clamp(FORK_LEFT_LANE * 0.7, -0.85, 0.85);
  let brake = false;
  for (const rival of race.rivals) {
    const dz = rival.progress - player.progress;
    if (dz <= 0 || dz > SEGMENT_LENGTH * 6) continue;
    if (Math.abs(rival.offset - player.x) < 0.52) {
      target = clamp(rival.offset + (player.x <= rival.offset ? -0.78 : 0.78), -0.85, 0.85);
      if (segment.fork === 'split') {
        // In the split, dodge within the player's own lane instead of across the island.
        const mid = (FORK_LEFT_LANE + FORK_RIGHT_LANE) / 2;
        target = player.x < mid
          ? clamp(target, -1.42, -0.68)
          : clamp(target, 0.22, 1.42);
      }
      if (dz < SEGMENT_LENGTH * 1.3 && rival.speed < player.speed) brake = true;
    }
  }
  const speedPercent = player.speed / MAX_SPEED;
  const sharpAhead = Math.abs(lookAhead.curve) >= 4;
  return {
    steer: clamp((target - player.x) * 2.4, -1, 1),
    accel: !brake && !(sharpAhead && speedPercent > 0.78),
    brake: brake || (sharpAhead && speedPercent > 0.9),
    // Fire a held item once it has been carried a moment, like a player would.
    useItem: Boolean(player.item) && player.itemAge > 1.6,
  };
}

function drive(race, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) updateRace(race, STEP, autopilotInput(race));
}

function rivalsAhead(race, segments) {
  return race.rivals.filter((rival) => {
    const dz = rival.progress - race.player.progress;
    return dz > 0 && dz < SEGMENT_LENGTH * segments;
  }).length;
}

/**
 * Stage the named scene on a fresh race dealt by `seed` and return { race, title }:
 * start is the grid under the title, play is the fight at the fork with an item in
 * hand, end is the moment after the flag, results up.
 */
export function stageShot(name, seed) {
  const race = createRace(seed);
  if (name === 'play') {
    // Drive in half-second strides, looking first for the fork moment: on the
    // approach or just into the split, at speed, with rivals in sight and an item
    // in hand — the frame that shows the whole game at once. Fall back to any
    // photogenic fight, then to wherever the cap lands. All deterministic.
    const fork = race.track.fork;
    let driven = 0;
    let chosen = false;
    while (driven < 44 && !chosen) {
      // Fine strides once the racing is under way, so the fork window — a couple of
      // seconds of road — is not stepped clean over.
      const stride = driven < 5 ? 0.5 : 0.25;
      drive(race, stride);
      driven += stride;
      if (race.phase !== 'racing' || driven < 5.5) continue;
      const segmentIndex = Math.floor(race.player.progress / SEGMENT_LENGTH) % race.track.totalSegments;
      // On the approach, short of the split: the direction sign is ahead in full
      // view, the road is already widening, and the median waits just up the road.
      const nearFork = fork && segmentIndex >= fork.splitStart - 30 && segmentIndex <= fork.splitStart - 5;
      const atSpeed = race.player.speed > MAX_SPEED * 0.45 && Math.abs(race.player.x) < 1.25;
      if (nearFork && atSpeed && rivalsAhead(race, 20) >= 1) chosen = true;
      else if (driven >= 34 && atSpeed && rivalsAhead(race, 14) >= 2 && Math.abs(race.player.x) < 0.9) chosen = true;
    }
    // The staged driver must be holding an item for the frame; if the orbs were
    // missed on the way, deal the seeker directly — the scene stays reproducible.
    if (!race.player.item) {
      race.player.item = 'seeker';
      race.player.itemAge = 0;
    }
    return { race, title: false };
  }
  if (name === 'end') {
    const capSteps = Math.round(420 / STEP);
    let steps = 0;
    while (race.phase !== 'finished' && steps < capSteps) {
      updateRace(race, STEP, autopilotInput(race));
      steps += 1;
    }
    drive(race, 1.2);
    return { race, title: false };
  }
  return { race, title: true };
}
