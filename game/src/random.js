// A small seeded random generator (mulberry32): the same seed always deals the same race,
// which is what makes the ?shot= scenes reproducible frame for frame.

/** Return a function that yields the seed's stream of numbers in [0, 1). */
export function createRandom(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random number in [min, max) from the stream. */
export function randomRange(next, min, max) {
  return min + next() * (max - min);
}

/** A random integer in [min, max] from the stream. */
export function randomInt(next, min, max) {
  return Math.floor(randomRange(next, min, max + 1));
}
