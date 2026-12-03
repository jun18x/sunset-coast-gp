// The Sunset Coast circuit: a closed loop of road segments built from straights, sweepers,
// one hairpin and a hill crest, with the height changes summing to zero so the end of the
// lap meets the start. Mid-lap the road forks around a median island into two lanes —
// the narrow, straighter shore lane on the left and the wide, winding hill lane on the
// right — then merges back into one road. Scenery (billboards, rocks, chevron boards,
// two lighthouses, the start gantry and the fork direction signs) is pinned to segments
// here; the renderer only draws what it is given.
import {
  FORK_ROAD_HALF, RUMBLE_LENGTH, SEGMENT_LENGTH,
} from './config.js';
import { randomInt } from './random.js';

export const SPRITE_BILLBOARD = 'billboard';
export const SPRITE_ROCK = 'rock';
export const SPRITE_CHEVRON = 'chevron';
export const SPRITE_LIGHTHOUSE = 'lighthouse';
export const SPRITE_GANTRY = 'gantry';
export const SPRITE_FORKSIGN = 'forksign';

function easeInOut(a, b, percent) {
  return a + (b - a) * (-Math.cos(percent * Math.PI) / 2 + 0.5);
}

/**
 * Build the circuit. `next` is the seeded random stream, used only for scenery spacing and
 * billboard variants, so a seed always builds the same shore.
 * Returns { segments, totalSegments, length, fork } where each segment is
 * { index, curve, y, width, fork, splitT, sprites: [{ kind, offset, variant }], finish }.
 * `width` is the road's half width in road units (1 normally, up to FORK_ROAD_HALF inside
 * the fork), `fork` is null or 'approach' | 'split' | 'merge', and `splitT` counts the
 * segments into the split (-1 outside it). `fork` on the track records the segment range
 * { start, splitStart, splitEnd, end } of the whole fork zone.
 */
export function buildTrack(next) {
  const segments = [];
  let lastY = 0;
  let forkInfo = null;

  function addSegment(curve, y, extra = {}) {
    const index = segments.length;
    segments.push({
      index,
      curve,
      y,
      width: extra.width ?? 1,
      fork: extra.fork ?? null,
      splitT: extra.splitT ?? -1,
      sprites: [],
      finish: false,
    });
  }

  function addRoad(enter, hold, leave, curve, height) {
    const startY = lastY;
    const endY = lastY + height;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n += 1) addSegment(easeInOut(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n += 1) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n += 1) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
    lastY = endY;
  }

  function addStraight(length, height = 0) {
    addRoad(length, length, length, 0, height);
  }

  /**
   * The fork: an approach that widens the road, a split that runs around the median
   * island (its curve swings right then left, summing near zero), and a merge that
   * narrows back. The whole section climbs `height`, like the crest it replaces.
   */
  function addFork(enter, split, leave, height) {
    const startY = lastY;
    const endY = lastY + height;
    const total = enter + split + leave;
    const start = segments.length;
    let n = 0;
    const seg = (curve, width, fork, splitT = -1) => {
      addSegment(curve, easeInOut(startY, endY, n / total), { width, fork, splitT });
      n += 1;
    };
    for (let i = 0; i < enter; i += 1) {
      seg(easeInOut(0, 1.2, i / enter), easeInOut(1, FORK_ROAD_HALF, i / enter), 'approach');
    }
    for (let i = 0; i < split; i += 1) {
      // Curve profile: ease up to a right-hand sweep, cross through zero at the middle
      // into a left-hand sweep of the same size, then settle toward the merge.
      const t = i / split;
      let curve;
      if (t < 0.12) curve = easeInOut(1.2, 1.8, t / 0.12);
      else if (t < 0.38) curve = 1.8;
      else if (t < 0.62) curve = easeInOut(1.8, -1.8, (t - 0.38) / 0.24);
      else if (t < 0.88) curve = -1.8;
      else curve = easeInOut(-1.8, 0.6, (t - 0.88) / 0.12);
      seg(curve, FORK_ROAD_HALF, 'split', i);
    }
    for (let i = 0; i < leave; i += 1) {
      seg(easeInOut(0.6, 0, i / leave), easeInOut(FORK_ROAD_HALF, 1, i / leave), 'merge');
    }
    forkInfo = {
      start,
      splitStart: start + enter,
      splitEnd: start + enter + split - 1,
      end: segments.length - 1,
    };
    lastY = endY;
  }

  // The lap, in order: shore straight, a climbing right sweeper, a descending left kink,
  // the lighthouse straight, a long left hairpin, the fork over the crest, a downhill
  // right sweeper, an S through the dunes, a fast right, and a short climb home.
  addStraight(10);
  addRoad(25, 25, 25, 2, 20);
  addRoad(15, 20, 15, -1, -40);
  addStraight(5);
  addRoad(30, 30, 30, -4, 10);
  addFork(14, 56, 14, 60);
  addRoad(20, 25, 20, 3, -50);
  addRoad(12, 12, 12, -2, 0);
  addRoad(12, 12, 12, 2, 15);
  addStraight(8);
  addRoad(25, 20, 25, 5, -20);
  addRoad(15, 15, 15, -3, 5);
  addStraight(6);

  const totalSegments = segments.length;

  // The checkered start/finish line lies across the first segments of the lap.
  for (let n = 0; n < RUMBLE_LENGTH; n += 1) segments[n].finish = true;
  segments[0].sprites.push({ kind: SPRITE_GANTRY, offset: 0, variant: 0 });

  // Direction signs for the fork: one early in the approach, one right at the split,
  // so the choice of lanes is never a surprise.
  if (forkInfo) {
    segments[forkInfo.start + 2].sprites.push({ kind: SPRITE_FORKSIGN, offset: 0, variant: 0 });
    segments[forkInfo.splitStart - 1].sprites.push({ kind: SPRITE_FORKSIGN, offset: 0, variant: 1 });
  }

  decorate(segments, next);
  return { segments, totalSegments, length: totalSegments * SEGMENT_LENGTH, fork: forkInfo };
}

/** Scatter the shore scenery: billboards and rocks along the straights, chevrons on hard corners. */
function decorate(segments, next) {
  const total = segments.length;
  for (let index = 26; index < total - 4; index += randomInt(next, 9, 15)) {
    const side = next() < 0.5 ? -1 : 1;
    const kind = next() < 0.62 ? SPRITE_BILLBOARD : SPRITE_ROCK;
    segments[index].sprites.push({
      kind,
      offset: side * (2.1 + next() * 1.3),
      variant: randomInt(next, 0, 2),
    });
  }
  // Chevron boards on the outside of the two hardest corners, where a driver wants warning.
  for (let index = 0; index < total; index += 1) {
    const segment = segments[index];
    if (Math.abs(segment.curve) >= 4 && index % 4 === 0) {
      segment.sprites.push({ kind: SPRITE_CHEVRON, offset: segment.curve > 0 ? -1.35 : 1.35, variant: 0 });
    }
  }
  // Two lighthouses on the sea side (the right), one past the kink and one before the S.
  const lighthouseSpots = [Math.floor(total * 0.24), Math.floor(total * 0.62)];
  for (const index of lighthouseSpots) {
    segments[index].sprites = segments[index].sprites.filter((sprite) => sprite.offset < 0);
    segments[index].sprites.push({ kind: SPRITE_LIGHTHOUSE, offset: 3.4, variant: 0 });
  }
}

/** The segment holding world distance `z`, wrapping around the lap. */
export function findSegment(track, z) {
  const index = Math.floor(z / SEGMENT_LENGTH) % track.totalSegments;
  return track.segments[(index + track.totalSegments) % track.totalSegments];
}

/**
 * The circuit's top-down outline for the course map, found by walking the segments and
 * turning the heading by each segment's curve. The game's curve values are tuned for
 * screen drift, not geography — integrated at full strength they wind the lap into
 * loops that cross themselves — so the outline integrates them at a legibility gain
 * (a fifth of full strength) and makes up the rest of the full turn as an even drift,
 * which keeps every corner's direction and relative size while drawing as one clean
 * loop. The leftover position error is spread evenly over the points, so the loop
 * closes exactly. Each point is { x, z, rx, rz }: the position in world units and the
 * unit vector pointing to the road's right-hand side there, for placing lane branches
 * and car dots.
 */
export function buildOutline(track) {
  const totalCurve = track.segments.reduce((sum, seg) => sum + seg.curve, 0);
  const gain = ((Math.PI * 2) / (totalCurve || 1)) * 0.2;
  const drift = (Math.PI * 2 - totalCurve * gain) / track.totalSegments;
  const points = [];
  let heading = 0;
  let x = 0;
  let z = 0;
  for (const seg of track.segments) {
    points.push({ x, z, rx: Math.cos(heading), rz: -Math.sin(heading) });
    heading += seg.curve * gain + drift;
    x += Math.sin(heading) * SEGMENT_LENGTH;
    z += Math.cos(heading) * SEGMENT_LENGTH;
  }
  const count = points.length;
  for (let i = 0; i < count; i += 1) {
    const share = i / count;
    points[i].x -= x * share;
    points[i].z -= z * share;
  }
  return points;
}
