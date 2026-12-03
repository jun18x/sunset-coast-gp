// Sunset Coast GP: shared constants. Every distance is in abstract world units; a segment is
// SEGMENT_LENGTH long and the road is ROAD_WIDTH wide (its half width, from centre to edge).
// Speeds are world units a second, so MAX_SPEED crosses a segment in one 1/60 s step.

export const GAME_TITLE = 'SUNSET COAST GP';

export const SEGMENT_LENGTH = 200;
export const RUMBLE_LENGTH = 3;
export const ROAD_WIDTH = 2000;
export const DRAW_DISTANCE = 170;
export const CAMERA_HEIGHT = 1050;
export const CAMERA_DEPTH = 0.84;
export const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH;

export const MAX_SPEED = SEGMENT_LENGTH * 60;
export const ACCEL = MAX_SPEED / 4.5;
export const BRAKE = -MAX_SPEED * 0.95;
export const COAST_DECEL = -MAX_SPEED / 6;
export const OFFROAD_DECEL = -MAX_SPEED * 0.75;
export const OFFROAD_LIMIT = MAX_SPEED / 4;
export const CENTRIFUGAL = 0.32;
export const STEER_RATE = 2.1;

export const TOTAL_LAPS = 3;
export const RIVAL_COUNT = 7;
export const COUNTDOWN_SECONDS = 3;

/** Display speed: the top speed reads as 318 km/h. */
export const TOP_SPEED_KMH = 318;

export const STEP = 1 / 60;

/** The player car's paint, and the seven rival liveries, told apart by colour and silhouette. */
export const PLAYER_COLOR = '#d8262c';
export const RIVAL_COLORS = ['#f2a007', '#2470c9', '#39a24b', '#e6e6e6', '#7a3fa0', '#12a5a5', '#e2601c'];

/** Short original driver tags for the standings panel, one per rival. */
export const RIVAL_NAMES = ['SOL', 'MARIN', 'AZUL', 'VERDE', 'LUNA', 'CORAL', 'EMBER'];

// ---- The fork: mid-lap the road widens around a median island into two lanes with
// ---- different characters, then merges back. Lane geometry is in road units, where
// ---- the normal road spans -1..1 and the widened fork road spans -FORK_ROAD_HALF..+half.
export const FORK_ROAD_HALF = 1.5;
/** The median island's edges: the left (shore) lane is -1.5..-0.55, the right (hill) lane 0.10..1.5. */
export const FORK_MEDIAN_LEFT = -0.55;
export const FORK_MEDIAN_RIGHT = 0.1;
/** Lane centres a driver aims for inside the split. */
export const FORK_LEFT_LANE = -1.02;
export const FORK_RIGHT_LANE = 0.8;
/** How much of the road's curve force each lane feels: the shore lane runs straighter and
 *  keeps its speed (the short way), the hill lane winds harder (the long way) but is wide. */
export const FORK_LEFT_CURVE_FACTOR = 0.45;
export const FORK_RIGHT_CURVE_FACTOR = 1.3;

// ---- Items: one held at a time, granted by the glowing orbs on the road. ----
/** Nitro Burst: seconds of raised top speed. */
export const ITEM_BOOST_TIME = 2.2;
export const ITEM_BOOST_FACTOR = 1.22;
/** Bubble Shield: seconds of protection, spent early if it blocks a hit. */
export const ITEM_SHIELD_TIME = 6;
/** How long a spin-out lasts, for whoever is hit by a slick or a seeker orb. */
export const SPIN_TIME = 0.9;

/** Sky and shore palette for the coastal sunset. */
export const COLORS = {
  skyTop: '#2e2a5e',
  skyMid: '#8a3d6e',
  skyLow: '#e2603c',
  horizon: '#f7a54b',
  sun: '#ffd98a',
  sunCore: '#fff3c4',
  sea: '#274b73',
  seaGlow: '#e2703a',
  sandLight: '#d9a066',
  sandDark: '#d29c60',
  roadLight: '#5a5a60',
  roadDark: '#54545a',
  rumbleLight: '#f3f0e8',
  rumbleDark: '#c22f35',
  lane: '#f7d774',
  grassLine: '#a8763e',
};
