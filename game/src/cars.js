// The cars: the seven rivals (their pace, lanes and gentle rubber-banding, so the field
// stays close for a whole race) and the one drawing routine every car on screen shares,
// player included. Cars are drawn from canvas shapes in rear view: shaped bodywork with
// gradient paint and a specular haunch line, glass with a sunset reflection, tail-light
// bar, plate, diffuser, exhausts, mirrors, wheels with a rim glint, and a rear wing or
// roof spoiler by silhouette — two silhouettes (winged coupe and hatch) so the field
// reads as different cars, not recolours of one. Item effects ride along in the same
// routine: a shield bubble, nitro flames, and the spin-out rotation.
import {
  FORK_LEFT_CURVE_FACTOR, FORK_LEFT_LANE, FORK_MEDIAN_LEFT, FORK_MEDIAN_RIGHT,
  FORK_RIGHT_CURVE_FACTOR, FORK_RIGHT_LANE, ITEM_BOOST_FACTOR, MAX_SPEED,
  RIVAL_COLORS, RIVAL_COUNT, SEGMENT_LENGTH,
} from './config.js';
import { randomRange } from './random.js';
import { findSegment } from './track.js';

/**
 * The starting grid: rivals ahead of the player in staggered slots, each with its own
 * top speed (the last slots are the quickest, so there is always someone to chase).
 * A rival is { color, silhouette, offset, progress, speed, topSpeed, phase,
 *              item, itemAge, spin, boost, shield, forkPref, forkLane, forkLap }.
 * forkPref is the route the driver fancies at the fork; forkLane/forkLap track the
 * route actually taken on the current lap.
 */
export function createRivals(next, track) {
  void track;
  const rivals = [];
  for (let index = 0; index < RIVAL_COUNT; index += 1) {
    rivals.push({
      color: RIVAL_COLORS[index],
      silhouette: index % 3 === 2 ? 'hatch' : 'coupe',
      offset: (index % 2 === 0 ? -1 : 1) * randomRange(next, 0.3, 0.55),
      progress: (index + 2) * SEGMENT_LENGTH * 2.4,
      speed: 0,
      topSpeed: MAX_SPEED * randomRange(next, 0.8, 0.86) + index * MAX_SPEED * 0.012,
      phase: randomRange(next, 0, Math.PI * 2),
      item: null,
      itemAge: 0,
      spin: 0,
      boost: 0,
      shield: 0,
      forkPref: next() < 0.5 ? -1 : 1,
      forkLane: 0,
      forkLap: -1,
    });
  }
  return rivals;
}

/** Which lane of the fork a rival takes this lap: their preference, flipped now and
 *  then by a deterministic hash of driver and lap so the field splits both ways. */
function chooseForkLane(rival, index, lap) {
  const flip = ((index * 7 + lap * 3) % 3) === 0;
  return flip ? -rival.forkPref : rival.forkPref;
}

/** Advance every rival: accelerate to its pace, ease off for corners, drift in its lane. */
export function updateRivals(rivals, track, playerProgress, raceTime, dt) {
  rivals.forEach((rival, index) => {
    const segment = findSegment(track, rival.progress);
    // Inside the fork the lanes feel different corners: the shore lane runs straighter,
    // the hill lane winds harder — the same split the player feels.
    let curveMag = Math.abs(segment.curve);
    if (segment.fork === 'split') {
      const laneFactor = rival.offset < (FORK_MEDIAN_LEFT + FORK_MEDIAN_RIGHT) / 2
        ? FORK_LEFT_CURVE_FACTOR : FORK_RIGHT_CURVE_FACTOR;
      curveMag *= laneFactor;
    }
    const cornerFactor = 1 - Math.min(curveMag * 0.028, 0.22);
    // Rubber-banding, kept gentle: a rival far behind finds a little pace, one far
    // ahead sheds a little, so the pack never strings out beyond sight.
    const gap = (playerProgress - rival.progress) / track.length;
    const bandFactor = Math.max(0.9, Math.min(1.1, 1 + gap * 0.35));
    let target = rival.topSpeed * (rival.boost > 0 ? ITEM_BOOST_FACTOR : 1) * cornerFactor * bandFactor;
    if (rival.spin > 0) target = MAX_SPEED * 0.16;
    const rate = target > rival.speed ? MAX_SPEED / 6 : MAX_SPEED / 2;
    rival.speed += Math.max(-rate * dt, Math.min(rate * dt, target - rival.speed));
    rival.progress += rival.speed * dt;

    if (rival.spin > 0) {
      // A spinning car wobbles across its lane while it gathers itself up.
      rival.offset += Math.sin(raceTime * 24 + rival.phase) * 0.7 * dt;
    } else if (segment.fork) {
      driveForkLane(rival, index, track, segment, dt);
    } else {
      // A slow lane wander, and a step aside when the car ahead is in the same lane.
      rival.offset += Math.sin(raceTime * 0.35 + rival.phase) * 0.05 * dt;
      for (const other of rivals) {
        if (other === rival) continue;
        const ahead = other.progress - rival.progress;
        if (ahead > 0 && ahead < SEGMENT_LENGTH * 1.6 && Math.abs(other.offset - rival.offset) < 0.4) {
          rival.offset += (rival.offset <= other.offset ? -1 : 1) * 0.55 * dt;
        }
      }
    }
    rival.offset = Math.max(-(segment.width ?? 1) - 0.35, Math.min((segment.width ?? 1) + 0.35, rival.offset));
    if (segment.fork === 'split') keepOutOfMedian(rival);
    else rival.offset = Math.max(-0.82, Math.min(0.82, rival.offset));
  });
}

/** Steer a rival to its chosen fork lane through the approach and split, then blend
 *  back to a normal lane through the merge. */
function driveForkLane(rival, index, track, segment, dt) {
  const lap = Math.floor(rival.progress / track.length);
  if (segment.fork === 'approach' && rival.forkLap !== lap) {
    rival.forkLap = lap;
    rival.forkLane = chooseForkLane(rival, index, lap);
  }
  if (segment.fork === 'merge') {
    const home = Math.max(-0.82, Math.min(0.82, rival.offset));
    rival.offset += (home - rival.offset) * Math.min(1, dt * 1.6);
    return;
  }
  const centre = rival.forkLane < 0 ? FORK_LEFT_LANE : FORK_RIGHT_LANE;
  const pull = segment.fork === 'approach' ? 1.5 : 2.6;
  rival.offset += Math.max(-pull * dt, Math.min(pull * dt, centre - rival.offset));
  // A whisper of wander inside the lane, never across the island.
  rival.offset += Math.sin(performance0(rival) + rival.phase) * 0.02 * dt;
}

/** The median island is solid: a rival nudged into its band is eased back into its lane. */
function keepOutOfMedian(rival) {
  const halfCar = 0.22;
  if (rival.offset + halfCar > FORK_MEDIAN_LEFT && rival.offset - halfCar < FORK_MEDIAN_RIGHT) {
    rival.offset = rival.offset < (FORK_MEDIAN_LEFT + FORK_MEDIAN_RIGHT) / 2
      ? FORK_MEDIAN_LEFT - halfCar
      : FORK_MEDIAN_RIGHT + halfCar;
  }
}

/** A rival's race distance as a lap count plus the distance into that lap. */
export function rivalLap(rival, track) {
  return Math.floor(rival.progress / track.length);
}

// A tiny deterministic time source for lane wander (the race clock is not passed this
// deep; the rival's own travelled distance serves just as well and stays reproducible).
function performance0(rival) {
  return rival.progress * 0.001;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draw one car in rear view: (x, y) is the centre of its contact patch, w its width.
 * opts: { brake, steer, spinAngle, shield, boost, flicker } — brake lights flare under
 * braking, steer leans the body, spinAngle rotates a spun-out car, shield wraps it in
 * its bubble, and boost trails nitro flames from the exhausts (flicker is a -1..1
 * shimmer the caller supplies, so staged frames stay reproducible).
 */
export function drawCar(ctx, x, y, w, color, silhouette, opts = {}) {
  const h = w * 0.46;
  const lean = (opts.steer ?? 0) * w * 0.02;
  const detailed = w > 30;
  ctx.save();
  ctx.translate(x, y);
  if (opts.spinAngle) ctx.rotate(opts.spinAngle);
  else ctx.rotate(lean / Math.max(w, 1));

  // Contact shadow: a tight dark core with a soft ambient falloff, grounding the car.
  const shadow = ctx.createRadialGradient(0, -h * 0.03, w * 0.1, 0, -h * 0.03, w * 0.58);
  shadow.addColorStop(0, 'rgba(16, 6, 3, 0.5)');
  shadow.addColorStop(0.7, 'rgba(16, 6, 3, 0.32)');
  shadow.addColorStop(1, 'rgba(16, 6, 3, 0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.03, w * 0.58, h * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rear tyres: dark sidewalls with a shaded tread band and a glint of alloy at the
  // rim, tucked under the arches at each corner.
  const wheelW = w * 0.135;
  const wheelH = h * 0.44;
  for (const side of [-1, 1]) {
    const wx = side < 0 ? -w * 0.5 : w * 0.5 - wheelW;
    const tyre = ctx.createLinearGradient(wx, 0, wx + wheelW, 0);
    tyre.addColorStop(0, '#0c0d10');
    tyre.addColorStop(0.5, '#23252b');
    tyre.addColorStop(1, '#0c0d10');
    ctx.fillStyle = tyre;
    roundRect(ctx, wx, -wheelH, wheelW, wheelH, wheelW * 0.32);
    ctx.fill();
    if (detailed) {
      ctx.fillStyle = 'rgba(190, 198, 210, 0.5)';
      ctx.beginPath();
      ctx.ellipse(wx + wheelW / 2, -wheelH * 0.3, wheelW * 0.26, wheelH * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Body: a wide rear haunch tapering to the roof line, painted with a multi-stop
  // gradient — bright over the haunches, deep in the lower valance.
  const bodyGrad = ctx.createLinearGradient(0, -h, 0, 0);
  bodyGrad.addColorStop(0, shade(color, 1.22));
  bodyGrad.addColorStop(0.34, shade(color, 1.1));
  bodyGrad.addColorStop(0.62, color);
  bodyGrad.addColorStop(0.86, shade(color, 0.78));
  bodyGrad.addColorStop(1, shade(color, 0.6));
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-w * 0.47, 0);
  ctx.lineTo(-w * 0.47, -h * 0.34);
  ctx.quadraticCurveTo(-w * 0.46, -h * 0.58, -w * 0.34, -h * 0.66);
  if (silhouette === 'hatch') {
    ctx.lineTo(-w * 0.27, -h * 0.94);
    ctx.quadraticCurveTo(0, -h * 1.0, w * 0.27, -h * 0.94);
    ctx.lineTo(w * 0.34, -h * 0.66);
  } else {
    ctx.lineTo(-w * 0.3, -h * 0.8);
    ctx.quadraticCurveTo(0, -h * 0.88, w * 0.3, -h * 0.8);
    ctx.lineTo(w * 0.34, -h * 0.66);
  }
  ctx.quadraticCurveTo(w * 0.46, -h * 0.58, w * 0.47, -h * 0.34);
  ctx.lineTo(w * 0.47, 0);
  ctx.closePath();
  ctx.fill();

  // A specular streak along the haunch line, the sunset catching the shoulder.
  ctx.strokeStyle = 'rgba(255, 235, 205, 0.4)';
  ctx.lineWidth = Math.max(1, h * 0.03);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-w * 0.44, -h * 0.52);
  ctx.quadraticCurveTo(0, -h * 0.63, w * 0.44, -h * 0.52);
  ctx.stroke();

  // Cabin glass: deep blue-black with a diagonal reflection band and the sunset
  // pooled along its lower edge.
  ctx.save();
  ctx.beginPath();
  if (silhouette === 'hatch') {
    ctx.moveTo(-w * 0.24, -h * 0.68);
    ctx.lineTo(-w * 0.2, -h * 0.9);
    ctx.quadraticCurveTo(0, -h * 0.96, w * 0.2, -h * 0.9);
    ctx.lineTo(w * 0.24, -h * 0.68);
  } else {
    ctx.moveTo(-w * 0.26, -h * 0.64);
    ctx.lineTo(-w * 0.21, -h * 0.78);
    ctx.quadraticCurveTo(0, -h * 0.84, w * 0.21, -h * 0.78);
    ctx.lineTo(w * 0.26, -h * 0.64);
  }
  ctx.closePath();
  const glass = ctx.createLinearGradient(-w * 0.25, -h * 0.95, w * 0.25, -h * 0.6);
  glass.addColorStop(0, '#3d5a74');
  glass.addColorStop(0.45, '#1d2733');
  glass.addColorStop(1, '#141c26');
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 244, 220, 0.28)';
  ctx.beginPath();
  ctx.moveTo(-w * 0.3, -h * 0.6);
  ctx.lineTo(-w * 0.05, -h * 0.98);
  ctx.lineTo(w * 0.08, -h * 0.98);
  ctx.lineTo(-w * 0.12, -h * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 150, 80, 0.3)';
  ctx.fillRect(-w * 0.27, -h * 0.68, w * 0.54, h * 0.05);
  ctx.restore();

  // Mirrors: small pods on stalks at the cabin's shoulders.
  if (detailed) {
    ctx.fillStyle = shade(color, 0.85);
    roundRect(ctx, -w * 0.4, -h * 0.72, w * 0.07, h * 0.07, h * 0.03);
    ctx.fill();
    roundRect(ctx, w * 0.33, -h * 0.72, w * 0.07, h * 0.07, h * 0.03);
    ctx.fill();
  }

  // The spoiler: a strut-and-blade wing with endplates on the coupe, a roof lip on
  // the hatch; either way it throws a soft shadow onto the body below it.
  if (silhouette !== 'hatch') {
    ctx.fillStyle = 'rgba(10, 6, 8, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.8, w * 0.4, h * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shade(color, 0.55);
    ctx.fillRect(-w * 0.3, -h * 0.86, w * 0.05, h * 0.14);
    ctx.fillRect(w * 0.25, -h * 0.86, w * 0.05, h * 0.14);
    const blade = ctx.createLinearGradient(0, -h * 0.97, 0, -h * 0.86);
    blade.addColorStop(0, shade(color, 1.05));
    blade.addColorStop(1, shade(color, 0.62));
    ctx.fillStyle = blade;
    roundRect(ctx, -w * 0.42, -h * 0.96, w * 0.84, h * 0.09, h * 0.04);
    ctx.fill();
    ctx.fillStyle = shade(color, 0.5);
    roundRect(ctx, -w * 0.44, -h * 0.99, w * 0.045, h * 0.14, h * 0.02);
    ctx.fill();
    roundRect(ctx, w * 0.395, -h * 0.99, w * 0.045, h * 0.14, h * 0.02);
    ctx.fill();
  } else {
    ctx.fillStyle = shade(color, 0.7);
    roundRect(ctx, -w * 0.26, -h * 1.0, w * 0.52, h * 0.06, h * 0.03);
    ctx.fill();
  }

  // The recessed rear panel between the lights, and the plate at its centre: a pale
  // rectangle with three dark bars standing in for its characters — no make, no name.
  ctx.fillStyle = 'rgba(10, 10, 14, 0.35)';
  roundRect(ctx, -w * 0.44, -h * 0.47, w * 0.88, h * 0.2, h * 0.05);
  ctx.fill();
  if (detailed) {
    ctx.fillStyle = '#e8e6da';
    roundRect(ctx, -w * 0.11, -h * 0.44, w * 0.22, h * 0.14, h * 0.02);
    ctx.fill();
    ctx.fillStyle = '#2a3242';
    for (let i = 0; i < 3; i += 1) {
      ctx.fillRect(-w * 0.075 + i * w * 0.055, -h * 0.415, w * 0.032, h * 0.09);
    }
  }

  // Tail lights: one full-width light bar, segmented, flaring under braking.
  const lightGrad = ctx.createLinearGradient(-w * 0.42, 0, w * 0.42, 0);
  const lamp = opts.brake ? '#ff6a5e' : '#d43a40';
  lightGrad.addColorStop(0, lamp);
  lightGrad.addColorStop(0.5, opts.brake ? '#ff8a7a' : '#e05055');
  lightGrad.addColorStop(1, lamp);
  ctx.fillStyle = lightGrad;
  if (opts.brake) {
    ctx.shadowColor = '#ff4a3e';
    ctx.shadowBlur = w * 0.06;
  }
  roundRect(ctx, -w * 0.42, -h * 0.42, w * 0.84, h * 0.085, h * 0.04);
  ctx.fill();
  ctx.shadowBlur = 0;
  if (detailed) {
    ctx.fillStyle = 'rgba(20, 8, 10, 0.45)';
    for (let i = 0; i < 5; i += 1) {
      ctx.fillRect(-w * 0.3 + i * w * 0.15, -h * 0.42, w * 0.012, h * 0.085);
    }
  }

  // Bumper and diffuser: a dark band with vertical fins, and the exhausts — metal
  // rims around dark bores, two on the coupe, one on the hatch.
  ctx.fillStyle = 'rgba(12, 12, 16, 0.6)';
  roundRect(ctx, -w * 0.47, -h * 0.17, w * 0.94, h * 0.17, h * 0.05);
  ctx.fill();
  if (detailed) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    for (let i = 0; i < 4; i += 1) {
      ctx.fillRect(-w * 0.2 + i * w * 0.11, -h * 0.15, w * 0.02, h * 0.11);
    }
  }
  const exhausts = silhouette === 'hatch' ? [0.16] : [-0.18, 0.18];
  for (const ex of exhausts) {
    const cx = ex * w;
    const r = w * 0.038;
    const metal = ctx.createRadialGradient(cx - r * 0.3, -h * 0.075 - r * 0.3, r * 0.2, cx, -h * 0.075, r);
    metal.addColorStop(0, '#c8ccd4');
    metal.addColorStop(0.7, '#6a6e78');
    metal.addColorStop(1, '#33363d');
    ctx.fillStyle = metal;
    ctx.beginPath();
    ctx.arc(cx, -h * 0.075, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0a0a0c';
    ctx.beginPath();
    ctx.arc(cx, -h * 0.075, r * 0.58, 0, Math.PI * 2);
    ctx.fill();
    // Nitro flames: twin cones of fire shimmering behind the pipes while boosted.
    if (opts.boost) {
      const flick = 0.75 + 0.25 * (opts.flicker ?? 0);
      const flameLen = h * 0.5 * flick;
      const flame = ctx.createLinearGradient(0, 0, 0, flameLen);
      flame.addColorStop(0, 'rgba(160, 220, 255, 0.95)');
      flame.addColorStop(0.35, 'rgba(255, 180, 60, 0.9)');
      flame.addColorStop(1, 'rgba(255, 90, 30, 0)');
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.9, -h * 0.05);
      ctx.lineTo(cx + r * 0.9, -h * 0.05);
      ctx.lineTo(cx, flameLen);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();

  // The shield bubble rides outside the body's rotation: a soap-film sphere with a
  // bright rim and one clean highlight arc.
  if (opts.shield) {
    const cx = x;
    const cy = y - h * 0.48;
    const r = w * 0.64;
    const bubble = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.15, cx, cy, r);
    bubble.addColorStop(0, 'rgba(190, 255, 235, 0.05)');
    bubble.addColorStop(0.8, 'rgba(122, 240, 200, 0.13)');
    bubble.addColorStop(1, 'rgba(122, 240, 200, 0.4)');
    ctx.fillStyle = bubble;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(210, 255, 240, 0.75)';
    ctx.lineWidth = Math.max(1, w * 0.012);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.97, Math.PI * 1.05, Math.PI * 1.55);
    ctx.stroke();
  }
}

/** Lighten (factor > 1) or darken a #rrggbb colour. */
export function shade(hex, factor) {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift) => Math.max(0, Math.min(255, Math.round(((value >> shift) & 0xff) * factor)));
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}
