// The renderer: everything the player sees, drawn on a 2D canvas. The world is a strip
// of road segments projected from a camera behind the player car (the classic segment
// projection: scale falls off with depth, curves accumulate as a sideways drift of the
// projected centre line). Behind the road, a painted shore in parallax layers: gradient
// sunset sky with drifting clouds, a low sun, two dune ridges sliding at different
// rates, and the sea on the right, glittering. On the road: the scenery pinned to its
// segments (which streams toward the camera and grows as it nears), the item orbs,
// slicks and seeker orbs, and the cars. On top of everything, the HUD: lap counter,
// position, race clock, lap times, the speed readout, the live standings panel, the
// course map with every car's dot on it (the fork's two lanes drawn as two strands),
// the held item and its fire button, and the pickup/use banner.
import {
  CAMERA_DEPTH, CAMERA_HEIGHT, COLORS, DRAW_DISTANCE, FORK_LEFT_LANE, FORK_MEDIAN_LEFT,
  FORK_MEDIAN_RIGHT, FORK_RIGHT_LANE, GAME_TITLE, MAX_SPEED, PLAYER_COLOR, PLAYER_Z,
  ROAD_WIDTH, RUMBLE_LENGTH, SEGMENT_LENGTH, SPIN_TIME, TOP_SPEED_KMH, TOTAL_LAPS,
} from './config.js';
import {
  buildOutline, findSegment, SPRITE_BILLBOARD, SPRITE_CHEVRON, SPRITE_FORKSIGN,
  SPRITE_GANTRY, SPRITE_LIGHTHOUSE, SPRITE_ROCK,
} from './track.js';
import { drawCar, shade } from './cars.js';
import { currentLap, formatTime, livePosition, standings } from './race.js';
import { ITEM_INFO } from './items.js';
import { itemButtonGeometry } from './input.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function mix(hexA, hexB, t) {
  const a = Number.parseInt(hexA.slice(1), 16);
  const b = Number.parseInt(hexB.slice(1), 16);
  const channel = (shift) => Math.round(lerp((a >> shift) & 0xff, (b >> shift) & 0xff, t));
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let skyOffset = 0;
  let duneOffset = 0;
  let duneFarOffset = 0;
  const outlineCache = new WeakMap();

  function project(point, cameraX, cameraY, cameraZ, width, height) {
    const dz = Math.max(point.worldZ - cameraZ, 1);
    point.scale = CAMERA_DEPTH / dz;
    point.screenX = Math.round(width / 2 + (point.scale * -cameraX * width) / 2);
    point.screenY = Math.round(height / 2 - (point.scale * (point.worldY - cameraY) * height) / 2);
    point.screenW = Math.round((point.scale * ROAD_WIDTH * width) / 2);
  }

  function drawBackground(race, width, height, horizon, time) {
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, COLORS.skyTop);
    sky.addColorStop(0.55, COLORS.skyMid);
    sky.addColorStop(0.85, COLORS.skyLow);
    sky.addColorStop(1, COLORS.horizon);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, horizon + 1);

    // Clouds: small soft smudges high in the sky, drifting slowly with the clock and
    // sliding a little against the curves — the slowest parallax layer of all. Kept
    // faint and broken into overlapping puffs so they read as cloud, not cargo.
    for (let i = 0; i < 5; i += 1) {
      const drift = ((i * 0.23 + time * 0.004 + skyOffset * 0.35) % 1.3) - 0.15;
      const cx = drift * width;
      const cy = horizon - height * (0.36 + (i % 3) * 0.055);
      const cw = width * (0.045 + (i % 3) * 0.016);
      const ch = height * 0.011;
      ctx.fillStyle = 'rgba(255, 196, 168, 0.16)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + cw * 0.55, cy + ch * 0.55, cw * 0.62, ch * 0.8, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - cw * 0.6, cy + ch * 0.45, cw * 0.55, ch * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 220, 190, 0.12)';
      ctx.beginPath();
      ctx.ellipse(cx + cw * 0.1, cy - ch * 0.3, cw * 0.55, ch * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // The sun, low over the sea, drifting a little against the curves.
    const sunX = width * 0.7 + skyOffset * width * 0.02;
    const sunY = horizon - height * 0.13;
    const sunR = height * 0.075;
    const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.4, sunX, sunY, sunR * 4.2);
    glow.addColorStop(0, 'rgba(255, 190, 100, 0.55)');
    glow.addColorStop(1, 'rgba(255, 150, 80, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - sunR * 4.2, sunY - sunR * 4.2, sunR * 8.4, sunR * 8.4);
    ctx.fillStyle = COLORS.sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.sunCore;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 0.72, 0, Math.PI * 2);
    ctx.fill();

    // Ground: warm sand from the horizon down.
    const ground = ctx.createLinearGradient(0, horizon, 0, height);
    ground.addColorStop(0, COLORS.sandLight);
    ground.addColorStop(1, COLORS.sandDark);
    ctx.fillStyle = ground;
    ctx.fillRect(0, horizon, width, height - horizon);

    // The sea, a band on the right of the shore, catching the sun — and glittering:
    // a handful of glints whose shimmer runs on the frame clock.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(width * 0.6, horizon);
    ctx.lineTo(width, horizon);
    ctx.lineTo(width, horizon + height * 0.16);
    ctx.lineTo(width * 0.66, horizon + height * 0.16);
    ctx.closePath();
    ctx.clip();
    const sea = ctx.createLinearGradient(0, horizon, 0, horizon + height * 0.16);
    sea.addColorStop(0, '#3d6a99');
    sea.addColorStop(1, COLORS.sea);
    ctx.fillStyle = sea;
    ctx.fillRect(width * 0.6, horizon, width * 0.4, height * 0.16);
    ctx.fillStyle = COLORS.seaGlow;
    const streakW = sunR * 1.5;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(sunX - streakW / 2, horizon, streakW, height * 0.16);
    ctx.globalAlpha = 0.25;
    for (let i = 0; i < 5; i += 1) {
      const y = horizon + (i + 0.5) * height * 0.03;
      ctx.fillRect(sunX - streakW * (0.4 + i * 0.22), y, streakW * (0.8 + i * 0.44), 1.5);
    }
    ctx.fillStyle = '#ffe9c0';
    for (let i = 0; i < 9; i += 1) {
      const gx = sunX + Math.sin(i * 12.9898) * streakW * (0.7 + (i % 3) * 0.35);
      const gy = horizon + ((i * 0.37) % 1) * height * 0.15 + height * 0.008;
      ctx.globalAlpha = 0.25 + 0.3 * (0.5 + 0.5 * Math.sin(time * 2.3 + i * 1.71));
      ctx.fillRect(gx, gy, streakW * 0.16, 1.6);
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // Dune silhouettes along the horizon, in two ridges: the far one paler and
    // slower, the near one darker and quicker — parallax depth against the curves.
    drawDuneRidge(horizon, height, width, duneFarOffset, 'rgba(178, 122, 74, 0.55)', 0.016, 7.3);
    drawDuneRidge(horizon, height, width, duneOffset, 'rgba(146, 94, 52, 0.85)', 0.028, 9.1);
  }

  function drawDuneRidge(horizon, height, width, offset, color, amp, freq) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, horizon + 1);
    for (let x = 0; x <= width; x += 16) {
      const t = (x + offset * width * 0.05) / width;
      const y = horizon - Math.abs(Math.sin(t * freq)) * height * amp - Math.sin(t * freq * 2.6) * height * 0.006;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, horizon + 1);
    ctx.closePath();
    ctx.fill();
  }

  function drawSegmentBand(seg, width) {
    const p1 = seg.proj1;
    const p2 = seg.proj2;
    const group = Math.floor(seg.index / RUMBLE_LENGTH) % 2 === 0;
    const wf = seg.width ?? 1;
    // Sand shoulder across the whole width, then rumble strip, then the road itself.
    ctx.fillStyle = group ? COLORS.sandLight : COLORS.sandDark;
    ctx.fillRect(0, p2.screenY, width, p1.screenY - p2.screenY + 1);
    const r1 = p1.screenW * wf * 1.14;
    const r2 = p2.screenW * wf * 1.14;
    polygon(ctx, p1.screenX - r1, p1.screenY, p1.screenX + r1, p1.screenY, p2.screenX + r2, p2.screenY, p2.screenX - r2, p2.screenY,
      group ? COLORS.rumbleLight : COLORS.rumbleDark);
    if (seg.finish) {
      drawFinishLine(p1, p2);
      return;
    }
    const w1 = p1.screenW * wf;
    const w2 = p2.screenW * wf;
    polygon(ctx, p1.screenX - w1, p1.screenY, p1.screenX + w1, p1.screenY,
      p2.screenX + w2, p2.screenY, p2.screenX - w2, p2.screenY,
      group ? COLORS.roadLight : COLORS.roadDark);
    if (seg.fork === 'split') {
      drawMedian(seg, group);
      // Dashed lane lines down each lane's centre, on alternate rumble groups.
      if (group) {
        for (const laneCentre of [FORK_LEFT_LANE, FORK_RIGHT_LANE]) {
          const l1 = p1.screenW * 0.03;
          const l2 = p2.screenW * 0.03;
          polygon(ctx,
            p1.screenX + laneCentre * p1.screenW - l1, p1.screenY,
            p1.screenX + laneCentre * p1.screenW + l1, p1.screenY,
            p2.screenX + laneCentre * p2.screenW + l2, p2.screenY,
            p2.screenX + laneCentre * p2.screenW - l2, p2.screenY, COLORS.lane);
        }
      }
      // Painted arrows on the first split segments, pointing the two ways.
      if (seg.splitT >= 0 && seg.splitT < 3) drawSplitArrows(seg);
      return;
    }
    // A dashed centre line, on alternate rumble groups.
    if (group) {
      const l1 = p1.screenW * 0.035;
      const l2 = p2.screenW * 0.035;
      polygon(ctx, p1.screenX - l1, p1.screenY, p1.screenX + l1, p1.screenY, p2.screenX + l2, p2.screenY, p2.screenX - l2, p2.screenY, COLORS.lane);
    }
  }

  /** The fork's median island: a raised stone strip down the middle of the split,
   *  banded like the rumble strips, with a post at its centre on near segments. */
  function drawMedian(seg, group) {
    const p1 = seg.proj1;
    const p2 = seg.proj2;
    polygon(ctx,
      p1.screenX + FORK_MEDIAN_LEFT * p1.screenW, p1.screenY,
      p1.screenX + FORK_MEDIAN_RIGHT * p1.screenW, p1.screenY,
      p2.screenX + FORK_MEDIAN_RIGHT * p2.screenW, p2.screenY,
      p2.screenX + FORK_MEDIAN_LEFT * p2.screenW, p2.screenY,
      group ? '#8a7c66' : '#7c6f5c');
    // A pale cap line along the island, so its edge reads at speed.
    const mid = (FORK_MEDIAN_LEFT + FORK_MEDIAN_RIGHT) / 2;
    const c1 = p1.screenW * 0.035;
    const c2 = p2.screenW * 0.035;
    polygon(ctx,
      p1.screenX + mid * p1.screenW - c1, p1.screenY,
      p1.screenX + mid * p1.screenW + c1, p1.screenY,
      p2.screenX + mid * p2.screenW + c2, p2.screenY,
      p2.screenX + mid * p2.screenW - c2, p2.screenY, '#e8dfc8');
    if (group && p1.screenW > 60) {
      const cx = p1.screenX + mid * p1.screenW;
      ctx.fillStyle = '#c22f35';
      ctx.beginPath();
      ctx.arc(cx, p1.screenY - p1.screenW * 0.05, p1.screenW * 0.028, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5d4a33';
      ctx.fillRect(cx - p1.screenW * 0.008, p1.screenY - p1.screenW * 0.05, p1.screenW * 0.016, p1.screenW * 0.05);
    }
  }

  /** Two white arrows painted on the road where the lanes divide. */
  function drawSplitArrows(seg) {
    const p1 = seg.proj1;
    const p2 = seg.proj2;
    ctx.fillStyle = 'rgba(244, 241, 232, 0.85)';
    for (const laneCentre of [FORK_LEFT_LANE, FORK_RIGHT_LANE]) {
      const dir = laneCentre < 0 ? -1 : 1;
      const bx1 = p1.screenX + laneCentre * p1.screenW;
      const bx2 = p2.screenX + laneCentre * p2.screenW;
      const shaft1 = p1.screenW * 0.09;
      const shaft2 = p2.screenW * 0.09;
      ctx.beginPath();
      ctx.moveTo(bx1 - shaft1, p1.screenY);
      ctx.lineTo(bx1 + shaft1, p1.screenY);
      ctx.lineTo(bx2 + shaft2, p2.screenY);
      ctx.lineTo(bx2 + shaft2 + dir * p2.screenW * 0.1, p2.screenY);
      ctx.lineTo((bx1 + bx2) / 2 + dir * p1.screenW * 0.22, (p1.screenY + p2.screenY) / 2);
      ctx.lineTo(bx2 - shaft2 - dir * p2.screenW * 0.1, p2.screenY);
      ctx.lineTo(bx2 - shaft2, p2.screenY);
      ctx.closePath();
      ctx.fill();
    }
  }

  /** The checkered start/finish line across one segment's band. */
  function drawFinishLine(p1, p2) {
    const cols = 10;
    const rows = 2;
    for (let row = 0; row < rows; row += 1) {
      const t1 = row / rows;
      const t2 = (row + 1) / rows;
      const y1 = lerp(p1.screenY, p2.screenY, t1);
      const y2 = lerp(p1.screenY, p2.screenY, t2);
      const xa1 = lerp(p1.screenX - p1.screenW, p2.screenX - p2.screenW, t1);
      const xb1 = lerp(p1.screenX + p1.screenW, p2.screenX + p2.screenW, t1);
      const xa2 = lerp(p1.screenX - p1.screenW, p2.screenX - p2.screenW, t2);
      const xb2 = lerp(p1.screenX + p1.screenW, p2.screenX + p2.screenW, t2);
      for (let col = 0; col < cols; col += 1) {
        const c1 = col / cols;
        const c2 = (col + 1) / cols;
        ctx.fillStyle = (row + col) % 2 === 0 ? '#15151a' : '#f4f1e8';
        ctx.beginPath();
        ctx.moveTo(lerp(xa1, xb1, c1), y1);
        ctx.lineTo(lerp(xa1, xb1, c2), y1);
        ctx.lineTo(lerp(xa2, xb2, c2), y2);
        ctx.lineTo(lerp(xa2, xb2, c1), y2);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // ---- scenery painters: each draws one sprite standing on the ground at (baseX, baseY),
  // ---- sized from the segment's projected road width w.

  function drawBillboard(baseX, baseY, w, variant) {
    const bw = w * 1.25;
    const bh = bw * 0.56;
    const top = baseY - bh;
    ctx.fillStyle = '#5d4630';
    ctx.fillRect(baseX - bw * 0.32, top + bh * 0.8, bw * 0.05, bh * 0.2);
    ctx.fillRect(baseX + bw * 0.27, top + bh * 0.8, bw * 0.05, bh * 0.2);
    ctx.fillStyle = '#20303e';
    ctx.fillRect(baseX - bw / 2, top, bw, bh * 0.8);
    const art = ctx.createLinearGradient(0, top, 0, top + bh * 0.6);
    art.addColorStop(0, '#3a2a5e');
    art.addColorStop(0.6, '#c94f36');
    art.addColorStop(1, '#f7a54b');
    ctx.fillStyle = art;
    ctx.fillRect(baseX - bw / 2 + bw * 0.03, top + bh * 0.04, bw * 0.94, bh * 0.56);
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath();
    ctx.arc(baseX + (variant - 1) * bw * 0.18, top + bh * 0.32, bh * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(32, 48, 62, 0.8)';
    ctx.lineWidth = Math.max(1, bh * 0.025);
    for (let i = 0; i < 3; i += 1) {
      const y = top + bh * (0.42 + i * 0.055);
      ctx.beginPath();
      ctx.moveTo(baseX - bw * 0.42, y);
      for (let px = 0; px <= 10; px += 1) {
        ctx.lineTo(baseX - bw * 0.42 + (px / 10) * bw * 0.84, y + Math.sin(px * 1.7 + variant) * bh * 0.01);
      }
      ctx.stroke();
    }
    if (bw > 90) {
      ctx.fillStyle = '#fff6e3';
      ctx.font = `700 ${Math.round(bh * 0.13)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(['COAST ROAD', 'SUNSET GP', 'DUNE DINER'][variant], baseX, top + bh * 0.7);
    }
  }

  function drawRock(baseX, baseY, w, variant) {
    const bw = w * 0.62;
    const bh = bw * (0.42 + variant * 0.07);
    ctx.fillStyle = '#8a6a52';
    ctx.beginPath();
    ctx.moveTo(baseX - bw / 2, baseY);
    ctx.lineTo(baseX - bw * 0.28, baseY - bh);
    ctx.lineTo(baseX + bw * 0.05, baseY - bh * 0.82);
    ctx.lineTo(baseX + bw * 0.3, baseY - bh * 0.45);
    ctx.lineTo(baseX + bw / 2, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 220, 170, 0.35)';
    ctx.beginPath();
    ctx.moveTo(baseX - bw * 0.28, baseY - bh);
    ctx.lineTo(baseX + bw * 0.05, baseY - bh * 0.82);
    ctx.lineTo(baseX - bw * 0.05, baseY - bh * 0.4);
    ctx.lineTo(baseX - bw * 0.3, baseY - bh * 0.55);
    ctx.closePath();
    ctx.fill();
  }

  function drawChevron(baseX, baseY, w, curve) {
    const bw = w * 0.34;
    const bh = bw * 0.8;
    const top = baseY - bh;
    ctx.fillStyle = '#4a3a28';
    ctx.fillRect(baseX - bw * 0.03, top + bh * 0.55, bw * 0.06, bh * 0.45);
    ctx.fillStyle = '#e86a17';
    ctx.fillRect(baseX - bw / 2, top, bw, bh * 0.58);
    ctx.strokeStyle = '#181410';
    ctx.lineWidth = Math.max(1.5, bw * 0.09);
    ctx.lineCap = 'round';
    const dir = curve > 0 ? 1 : -1;
    for (let i = -1; i <= 1; i += 1) {
      const cx = baseX + i * bw * 0.26;
      ctx.beginPath();
      ctx.moveTo(cx - dir * bw * 0.09, top + bh * 0.12);
      ctx.lineTo(cx + dir * bw * 0.09, top + bh * 0.29);
      ctx.lineTo(cx - dir * bw * 0.09, top + bh * 0.46);
      ctx.stroke();
    }
  }

  function drawLighthouse(baseX, baseY, w) {
    const bw = w * 0.5;
    const bh = bw * 3.3;
    const top = baseY - bh;
    ctx.fillStyle = '#7c5a3c';
    ctx.beginPath();
    ctx.ellipse(baseX, baseY, bw * 0.85, bh * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    const bands = 5;
    for (let i = 0; i < bands; i += 1) {
      const t1 = i / bands;
      const t2 = (i + 1) / bands;
      const wTop = lerp(bw * 0.34, bw * 0.5, t2);
      const wBot = lerp(bw * 0.34, bw * 0.5, t1);
      ctx.fillStyle = i % 2 === 0 ? '#e8e2d4' : '#c22f35';
      ctx.beginPath();
      ctx.moveTo(baseX - wTop / 2, baseY - bh * 0.88 * t2 - bh * 0.02);
      ctx.lineTo(baseX + wTop / 2, baseY - bh * 0.88 * t2 - bh * 0.02);
      ctx.lineTo(baseX + wBot / 2, baseY - bh * 0.88 * t1 - bh * 0.02);
      ctx.lineTo(baseX - wBot / 2, baseY - bh * 0.88 * t1 - bh * 0.02);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#22303c';
    ctx.fillRect(baseX - bw * 0.2, top, bw * 0.4, bh * 0.1);
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(baseX - bw * 0.13, top + bh * 0.025, bw * 0.26, bh * 0.055);
    ctx.beginPath();
    ctx.moveTo(baseX - bw * 0.26, top);
    ctx.lineTo(baseX, top - bh * 0.045);
    ctx.lineTo(baseX + bw * 0.26, top);
    ctx.closePath();
    ctx.fillStyle = '#8c2f35';
    ctx.fill();
  }

  function drawGantry(seg, width) {
    const p = seg.proj1;
    if (p.screenW < 26) return;
    const topY = p.screenY - p.screenW * 0.52;
    const postW = Math.max(2, p.screenW * 0.045);
    ctx.fillStyle = '#2c3440';
    ctx.fillRect(p.screenX - p.screenW * 1.12, topY, postW, p.screenY - topY);
    ctx.fillRect(p.screenX + p.screenW * 1.12 - postW, topY, postW, p.screenY - topY);
    const bannerH = p.screenW * 0.17;
    ctx.fillStyle = '#1d2733';
    ctx.fillRect(p.screenX - p.screenW * 1.12, topY, p.screenW * 2.24, bannerH);
    const sq = bannerH / 2;
    for (let i = 0; i < Math.floor((p.screenW * 2.24) / sq); i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#f4f1e8' : '#15151a';
      ctx.fillRect(p.screenX - p.screenW * 1.12 + i * sq, topY, sq, sq * 0.32);
      ctx.fillStyle = i % 2 === 0 ? '#15151a' : '#f4f1e8';
      ctx.fillRect(p.screenX - p.screenW * 1.12 + i * sq, topY + bannerH - sq * 0.32, sq, sq * 0.32);
    }
    if (p.screenW > 60 && p.screenW < 420) {
      ctx.fillStyle = '#ffd98a';
      ctx.font = `800 ${Math.round(bannerH * 0.36)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('START · FINISH', p.screenX, topY + bannerH * 0.52);
    }
  }

  /** The fork direction sign: an overhead board split in two, an arrow and a promise
   *  on each side — shore to the left (short, narrow), hill to the right (long, wide). */
  function drawForkSign(seg) {
    const p = seg.proj1;
    if (p.screenW < 24) return;
    const half = p.screenW * (seg.width ?? 1) * 1.04;
    const topY = p.screenY - p.screenW * 0.58;
    const boardH = p.screenW * 0.3;
    const postW = Math.max(2, p.screenW * 0.04);
    ctx.fillStyle = '#2c3440';
    ctx.fillRect(p.screenX - half, topY, postW, p.screenY - topY);
    ctx.fillRect(p.screenX + half - postW, topY, postW, p.screenY - topY);
    // Left half: the shore route. Right half: the hill route.
    ctx.fillStyle = '#0f4c5c';
    ctx.fillRect(p.screenX - half, topY, half * 2 * 0.5 + half * 0.0, boardH);
    ctx.fillStyle = '#8a4b12';
    ctx.fillRect(p.screenX, topY, half, boardH);
    ctx.fillStyle = '#1d2733';
    ctx.fillRect(p.screenX - half, topY, half * 2, boardH * 0.12);
    ctx.fillRect(p.screenX - half, topY + boardH * 0.88, half * 2, boardH * 0.12);
    if (p.screenW > 52 && p.screenW < 720) {
      const cy = topY + boardH * 0.5;
      drawSignArrow(p.screenX - half * 0.52, cy, -1, boardH * 0.3);
      drawSignArrow(p.screenX + half * 0.52, cy, 1, boardH * 0.3);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(boardH * 0.3)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SHORE', p.screenX - half * 0.52, cy - boardH * 0.24);
      ctx.fillText('HILL', p.screenX + half * 0.52, cy - boardH * 0.24);
      ctx.font = `600 ${Math.round(boardH * 0.17)}px system-ui, sans-serif`;
      ctx.fillStyle = '#ffe9c9';
      ctx.fillText('SHORT · NARROW', p.screenX - half * 0.52, cy + boardH * 0.27);
      ctx.fillText('LONG · WIDE', p.screenX + half * 0.52, cy + boardH * 0.27);
    }
  }

  function drawSignArrow(cx, cy, dir, size) {
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath();
    ctx.moveTo(cx - dir * size * 0.5, cy - size * 0.18);
    ctx.lineTo(cx + dir * size * 0.1, cy - size * 0.18);
    ctx.lineTo(cx + dir * size * 0.1, cy - size * 0.5);
    ctx.lineTo(cx + dir * size * 0.62, cy);
    ctx.lineTo(cx + dir * size * 0.1, cy + size * 0.5);
    ctx.lineTo(cx + dir * size * 0.1, cy + size * 0.18);
    ctx.lineTo(cx - dir * size * 0.5, cy + size * 0.18);
    ctx.closePath();
    ctx.fill();
  }

  function drawSprite(seg, sprite, width) {
    const p = seg.proj1;
    const baseX = p.screenX + sprite.offset * p.screenW;
    const baseY = p.screenY;
    if (sprite.kind !== SPRITE_GANTRY && sprite.kind !== SPRITE_FORKSIGN
      && (baseY < -40 || baseX < -p.screenW * 3 || baseX > width + p.screenW * 3)) return;
    if (seg.clipY < baseY) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, seg.clipY + 1);
      ctx.clip();
    }
    if (sprite.kind === SPRITE_BILLBOARD) drawBillboard(baseX, baseY, p.screenW, sprite.variant);
    else if (sprite.kind === SPRITE_ROCK) drawRock(baseX, baseY, p.screenW, sprite.variant);
    else if (sprite.kind === SPRITE_CHEVRON) drawChevron(baseX, baseY, p.screenW, seg.curve);
    else if (sprite.kind === SPRITE_LIGHTHOUSE) drawLighthouse(baseX, baseY, p.screenW);
    else if (sprite.kind === SPRITE_GANTRY) drawGantry(seg, width);
    else if (sprite.kind === SPRITE_FORKSIGN) drawForkSign(seg);
    if (seg.clipY < baseY) ctx.restore();
  }

  // ---- the item world: pickup orbs, dropped slicks, seeker orbs ----

  /** A pickup orb: a glowing amber sphere bobbing over its ground ring. */
  function drawPickupOrb(seg, orb, width, time) {
    const p = seg.proj1;
    const p2 = seg.proj2;
    const frac = 0.5;
    const groundX = lerp(p.screenX, p2.screenX, frac) + orb.offset * lerp(p.screenW, p2.screenW, frac);
    const groundY = lerp(p.screenY, p2.screenY, frac);
    const scale = lerp(p.scale, p2.scale, frac);
    const r = scale * 260 * (width / 2);
    if (r < 2 || groundY < -30) return;
    const bob = Math.sin(time * 2.6 + seg.index * 1.3) * r * 0.22;
    const cy = groundY - r * 1.5 + bob;
    ctx.save();
    if (seg.clipY < groundY) {
      ctx.beginPath();
      ctx.rect(0, 0, width, seg.clipY + 1);
      ctx.clip();
    }
    // The ground ring it hovers over.
    ctx.strokeStyle = 'rgba(255, 200, 110, 0.65)';
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.beginPath();
    ctx.ellipse(groundX, groundY, r * 0.95, r * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();
    // The orb itself, lit like a small sun.
    const glowBall = ctx.createRadialGradient(groundX - r * 0.3, cy - r * 0.3, r * 0.15, groundX, cy, r);
    glowBall.addColorStop(0, '#fff6d8');
    glowBall.addColorStop(0.45, '#ffc95e');
    glowBall.addColorStop(1, 'rgba(232, 106, 23, 0.92)');
    ctx.fillStyle = glowBall;
    ctx.beginPath();
    ctx.arc(groundX, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (r > 9) {
      ctx.fillStyle = 'rgba(120, 50, 10, 0.85)';
      ctx.font = `800 ${Math.round(r * 1.15)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', groundX, cy + r * 0.06);
    }
    ctx.restore();
  }

  /** A dropped oil slick: a dark, faintly shining patch across one lane. */
  function drawSlick(seg, slick, width) {
    const p = seg.proj1;
    const p2 = seg.proj2;
    const frac = 0.5;
    const cx = lerp(p.screenX, p2.screenX, frac) + slick.offset * lerp(p.screenW, p2.screenW, frac);
    const cy = lerp(p.screenY, p2.screenY, frac);
    const w = lerp(p.screenW, p2.screenW, frac) * 0.52;
    if (w < 3 || cy < -20) return;
    ctx.save();
    if (seg.clipY < cy) {
      ctx.beginPath();
      ctx.rect(0, 0, width, seg.clipY + 1);
      ctx.clip();
    }
    ctx.fillStyle = 'rgba(14, 12, 26, 0.78)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, w / 2, w * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(150, 140, 255, 0.35)';
    ctx.beginPath();
    ctx.ellipse(cx - w * 0.14, cy - w * 0.03, w * 0.2, w * 0.05, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** A seeker orb in flight: a cyan sphere with a pulsing ring and a short trail. */
  function drawSeekerOrb(seg, orb, frac, width, time) {
    const p = seg.proj1;
    const p2 = seg.proj2;
    const cx = lerp(p.screenX, p2.screenX, frac) + orb.offset * lerp(p.screenW, p2.screenW, frac);
    const cy = lerp(p.screenY, p2.screenY, frac);
    const scale = lerp(p.scale, p2.scale, frac);
    const r = scale * 190 * (width / 2);
    if (r < 1.6 || cy < -20) return;
    const lift = r * 1.1;
    ctx.save();
    if (seg.clipY < cy) {
      ctx.beginPath();
      ctx.rect(0, 0, width, seg.clipY + 1);
      ctx.clip();
    }
    ctx.fillStyle = 'rgba(92, 214, 255, 0.3)';
    ctx.beginPath();
    ctx.arc(cx, cy - lift + r * 0.9, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
    const ball = ctx.createRadialGradient(cx - r * 0.3, cy - lift - r * 0.3, r * 0.15, cx, cy - lift, r);
    ball.addColorStop(0, '#eafcff');
    ball.addColorStop(0.5, '#5cd6ff');
    ball.addColorStop(1, 'rgba(30, 110, 200, 0.95)');
    ctx.fillStyle = ball;
    ctx.beginPath();
    ctx.arc(cx, cy - lift, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(190, 245, 255, ${0.55 + 0.3 * Math.sin(time * 9)})`;
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.beginPath();
    ctx.arc(cx, cy - lift, r * 1.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // ---- item icons, drawn the same way in the HUD box, the fire button and the banner ----

  function drawItemIcon(kind, cx, cy, size) {
    const s = size;
    ctx.save();
    ctx.translate(cx, cy);
    if (kind === 'nitro') {
      // A lightning bolt, amber on orange.
      ctx.fillStyle = '#ff8a2a';
      ctx.strokeStyle = '#ffb03a';
      ctx.lineWidth = s * 0.06;
      ctx.beginPath();
      ctx.moveTo(s * 0.12, -s * 0.5);
      ctx.lineTo(-s * 0.28, s * 0.08);
      ctx.lineTo(-s * 0.02, s * 0.08);
      ctx.lineTo(-s * 0.12, s * 0.5);
      ctx.lineTo(s * 0.28, -s * 0.08);
      ctx.lineTo(s * 0.02, -s * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'slick') {
      // An oil drop, violet-dark with a shine.
      const drop = ctx.createLinearGradient(0, -s * 0.5, 0, s * 0.5);
      drop.addColorStop(0, '#6a5acd');
      drop.addColorStop(1, '#241a4e');
      ctx.fillStyle = drop;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.5);
      ctx.quadraticCurveTo(s * 0.42, s * 0.05, s * 0.34, s * 0.22);
      ctx.quadraticCurveTo(s * 0.26, s * 0.5, 0, s * 0.5);
      ctx.quadraticCurveTo(-s * 0.26, s * 0.5, -s * 0.34, s * 0.22);
      ctx.quadraticCurveTo(-s * 0.42, s * 0.05, 0, -s * 0.5);
      ctx.fill();
      ctx.fillStyle = 'rgba(230, 225, 255, 0.75)';
      ctx.beginPath();
      ctx.ellipse(-s * 0.13, s * 0.16, s * 0.08, s * 0.14, 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'seeker') {
      // A seeking eye-orb: cyan sphere, dark pupil, orbit ring.
      const ball = ctx.createRadialGradient(-s * 0.15, -s * 0.15, s * 0.08, 0, 0, s * 0.42);
      ball.addColorStop(0, '#eafcff');
      ball.addColorStop(0.55, '#5cd6ff');
      ball.addColorStop(1, '#1e6ec8');
      ctx.fillStyle = ball;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0d2f52';
      ctx.beginPath();
      ctx.arc(s * 0.05, 0, s * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190, 245, 255, 0.85)';
      ctx.lineWidth = s * 0.05;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.52, s * 0.2, -0.5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (kind === 'shield') {
      // A soap bubble: translucent fill, bright rim, one highlight arc.
      const bubble = ctx.createRadialGradient(-s * 0.14, -s * 0.16, s * 0.06, 0, 0, s * 0.46);
      bubble.addColorStop(0, 'rgba(200, 255, 238, 0.12)');
      bubble.addColorStop(0.8, 'rgba(122, 240, 200, 0.25)');
      bubble.addColorStop(1, 'rgba(122, 240, 200, 0.6)');
      ctx.fillStyle = bubble;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.46, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(215, 255, 242, 0.9)';
      ctx.lineWidth = s * 0.05;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.44, Math.PI * 1.05, Math.PI * 1.55);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- HUD and overlays ----

  function panel(x, y, w, h, u) {
    ctx.fillStyle = 'rgba(13, 10, 24, 0.55)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8 * u);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 220, 160, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function label(text, x, y, size, color, align = 'left', weight = 700) {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${Math.round(size)}px system-ui, 'Segoe UI', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, x, y);
  }

  function drawHUD(race, width, height, u) {
    const lap = currentLap(race);
    const inRace = race.phase !== 'countdown';
    panel(14 * u, 12 * u, 168 * u, 96 * u, u);
    label('LAP', 26 * u, 36 * u, 13 * u, '#ffb27a');
    label(`${lap} / ${TOTAL_LAPS}`, 26 * u, 66 * u, 30 * u, '#ffffff');
    label(`LAP TIME  ${inRace ? formatTime(Math.max(0, race.raceTime - race.lapStart)) : '--:--.---'}`, 26 * u, 88 * u, 12.5 * u, '#e8ddcf', 'left', 600);

    panel(width / 2 - 62 * u, 12 * u, 124 * u, 62 * u, u);
    label('POS', width / 2, 32 * u, 12 * u, '#ffb27a', 'center');
    const shownPosition = race.phase === 'finished' && race.finishPosition !== null ? race.finishPosition : livePosition(race);
    label(`${shownPosition} / ${race.rivals.length + 1}`, width / 2, 62 * u, 28 * u, '#ffffff', 'center');

    panel(width - 182 * u, 12 * u, 168 * u, 96 * u, u);
    label('TIME', width - 26 * u, 36 * u, 13 * u, '#ffb27a', 'right');
    label(formatTime(race.raceTime), width - 26 * u, 66 * u, 24 * u, '#ffffff', 'right');
    label(`BEST  ${formatTime(race.bestLapTime)}`, width - 26 * u, 88 * u, 12.5 * u, '#e8ddcf', 'right', 600);

    panel(width - 182 * u, height - 108 * u, 168 * u, 96 * u, u);
    const kmh = Math.round((race.player.speed / MAX_SPEED) * TOP_SPEED_KMH);
    label(String(kmh), width - 62 * u, height - 34 * u, 52 * u, '#ffffff', 'right', 800);
    label('km/h', width - 24 * u, height - 34 * u, 16 * u, '#ffb27a', 'right');
    label(race.offroad && race.player.speed > 10 ? 'OFF ROAD!' : 'SPEED', width - 26 * u, height - 84 * u, 12 * u,
      race.offroad && race.player.speed > 10 ? '#ff7a5c' : '#e8ddcf', 'right', 600);
  }

  /** The held item, in a box under the position panel: icon, name, and the fire hint. */
  function drawItemBox(race, width, u, time) {
    const bw = 118 * u;
    const bh = 104 * u;
    const bx = width / 2 - bw / 2;
    const by = 84 * u;
    panel(bx, by, bw, bh, u);
    const item = race.player.item;
    if (item) {
      const pulse = 1 + 0.05 * Math.sin(time * 5);
      drawItemIcon(item, width / 2, by + 38 * u, 44 * u * pulse);
      label(ITEM_INFO[item].name, width / 2, by + 76 * u, 12.5 * u, ITEM_INFO[item].color, 'center', 800);
      label('SPACE / TAP — USE', width / 2, by + 94 * u, 9.5 * u, '#e8ddcf', 'center', 600);
    } else {
      label('ITEM', width / 2, by + 44 * u, 15 * u, 'rgba(232, 221, 207, 0.55)', 'center', 700);
      label('DRIVE THROUGH', width / 2, by + 70 * u, 9.5 * u, 'rgba(232, 221, 207, 0.55)', 'center', 600);
      label('A GLOWING ORB', width / 2, by + 84 * u, 9.5 * u, 'rgba(232, 221, 207, 0.55)', 'center', 600);
    }
    // Active effect chips under the box: what is running on the player right now.
    const chips = [];
    if (race.player.boost > 0) chips.push(['NITRO', ITEM_INFO.nitro.color]);
    if (race.player.shield > 0) chips.push(['SHIELD', ITEM_INFO.shield.color]);
    if (race.player.spin > 0) chips.push(['SPINNING!', '#ff7a5c']);
    chips.forEach(([text, color], i) => {
      label(text, width / 2, by + bh + 20 * u + i * 17 * u, 12 * u, color, 'center', 800);
    });
  }

  /** The pickup/use banner: a pill of text near the top centre that fades itself out. */
  function drawBanner(race, width, u) {
    if (!race.banner || race.bannerT <= 0) return;
    const alpha = clamp(race.bannerT / 0.45, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    const text = race.banner;
    ctx.font = `800 ${Math.round(21 * u)}px system-ui, sans-serif`;
    const tw = ctx.measureText(text).width + 44 * u;
    const bx = width / 2 - tw / 2;
    const by = 206 * u;
    ctx.fillStyle = 'rgba(13, 10, 24, 0.66)';
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, 40 * u, 20 * u);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 217, 138, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    label(text, width / 2, by + 28 * u, 21 * u, '#ffd98a', 'center', 800);
    ctx.restore();
  }

  /** The live standings: the whole field in race order, the player's row lit. */
  function drawStandings(race, u) {
    const rows = standings(race);
    const x = 14 * u;
    const y = 120 * u;
    const w = 158 * u;
    const rowH = 21.5 * u;
    const h = 30 * u + rows.length * rowH + 6 * u;
    panel(x, y, w, h, u);
    label('STANDINGS', x + 12 * u, y + 21 * u, 12 * u, '#ffb27a');
    rows.forEach((row, i) => {
      const ry = y + 30 * u + i * rowH;
      if (row.player) {
        ctx.fillStyle = 'rgba(255, 178, 90, 0.28)';
        ctx.beginPath();
        ctx.roundRect(x + 5 * u, ry + 2 * u, w - 10 * u, rowH - 3 * u, 5 * u);
        ctx.fill();
      }
      label(String(i + 1), x + 14 * u, ry + 16 * u, 13 * u, '#e8ddcf', 'left', 700);
      ctx.fillStyle = row.color;
      ctx.beginPath();
      ctx.roundRect(x + 32 * u, ry + 5 * u, 13 * u, 11 * u, 3 * u);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      label(row.name, x + 54 * u, ry + 16 * u, 13 * u, row.player ? '#ffffff' : '#e8ddcf', 'left', row.player ? 800 : 600);
    });
  }

  /** The course outline, normalised once per track into a unit box for the map panel. */
  function outlineFor(track) {
    let cached = outlineCache.get(track);
    if (cached) return cached;
    const points = buildOutline(track);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    // Into map-plane coords: x stays x, z flips (north up), and the right vector's
    // second component flips with it.
    const plane = points.map((p) => ({ x: p.x, y: -p.z, rx: p.rx, ry: -p.rz }));
    for (const p of plane) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    cached = {
      points: plane,
      minX,
      minY,
      spanX: Math.max(maxX - minX, 1),
      spanY: Math.max(maxY - minY, 1),
      span: Math.max(maxX - minX, maxY - minY, 1),
    };
    outlineCache.set(track, cached);
    return cached;
  }

  /**
   * The course map: the circuit outline in the bottom-left panel, the fork drawn as
   * two strands that part and rejoin, and a dot for every car, moving live. A dot's
   * lateral offset follows its real lane offset, so a car in the fork sits on the
   * strand it chose.
   */
  function drawMinimap(race, width, height, u) {
    const size = 196 * u;
    const x = 14 * u;
    const y = height - 14 * u - size - 24 * u;
    panel(x, y, size, size + 24 * u, u);
    label('COURSE MAP', x + 12 * u, y + 17 * u, 11.5 * u, '#ffb27a');
    const pad = 16 * u;
    const inner = size - pad * 2;
    const { points, minX, minY, span, spanX, spanY } = outlineFor(race.track);
    // Fit the outline's bounding box into the square map area, centred on the slack axis.
    const offX = (inner - (spanX / span) * inner) / 2;
    const offY = (inner - (spanY / span) * inner) / 2;
    const toScreen = (p) => ({
      x: x + pad + offX + ((p.x - minX) / span) * inner,
      y: y + 24 * u + pad + offY + ((p.y - minY) / span) * inner,
    });
    // Lateral offsets: one road unit sideways is ROAD_WIDTH world units along the
    // outline; the map exaggerates it to half scale so the fork's strands separate
    // visibly. latPx turns a lane offset into panel pixels along a point's right vector.
    const latPx = (laneX, ease) => laneX * (ROAD_WIDTH * 0.5) * ease * (inner / span);
    const forkEase = (seg) => clamp(((seg.width ?? 1) - 1) / 0.5, 0, 1);
    const branchPoint = (i, laneCentre) => {
      const p = points[i];
      const s = toScreen(p);
      const lat = latPx(laneCentre, forkEase(race.track.segments[i]));
      return { x: s.x + p.rx * lat, y: s.y + p.ry * lat };
    };
    // The two fork strands, drawn under the main outline.
    for (const laneCentre of [FORK_LEFT_LANE, FORK_RIGHT_LANE]) {
      ctx.strokeStyle = 'rgba(255, 233, 201, 0.55)';
      ctx.lineWidth = 1.6 * u;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= points.length; i += 1) {
        const idx = i % points.length;
        if (forkEase(race.track.segments[idx]) <= 0.02 && started && i > 0) {
          // Back on the single road: close the strand at the centreline and stop.
          const s = toScreen(points[idx]);
          ctx.lineTo(s.x, s.y);
          started = false;
          continue;
        }
        if (forkEase(race.track.segments[idx]) <= 0.02) continue;
        const b = branchPoint(idx, laneCentre);
        if (!started) {
          const s = toScreen(points[idx]);
          ctx.moveTo(s.x, s.y);
          started = true;
        }
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }
    // The main outline.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2 * u;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach((p, i) => {
      const s = toScreen(p);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
    ctx.stroke();
    // The start tick.
    const start = toScreen(points[0]);
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = 2.4 * u;
    ctx.beginPath();
    ctx.moveTo(start.x - points[0].rx * 6 * u, start.y - points[0].ry * 6 * u);
    ctx.lineTo(start.x + points[0].rx * 6 * u, start.y + points[0].ry * 6 * u);
    ctx.stroke();
    // The dots: rivals in their colours, the player ringed and larger.
    const dotAt = (progress, laneX) => {
      const total = race.track.totalSegments;
      const pos = ((progress % race.track.length) + race.track.length) % race.track.length;
      const idx = Math.floor(pos / SEGMENT_LENGTH) % total;
      const frac = (pos % SEGMENT_LENGTH) / SEGMENT_LENGTH;
      const a = points[idx];
      const b = points[(idx + 1) % total];
      const base = {
        x: lerp(a.x, b.x, frac),
        y: lerp(a.y, b.y, frac),
        rx: lerp(a.rx, b.rx, frac),
        ry: lerp(a.ry, b.ry, frac),
      };
      const s = toScreen(base);
      const e = forkEase(race.track.segments[idx]);
      const lat = latPx(laneX, 0.25 + 0.75 * e);
      return { x: s.x + base.rx * lat, y: s.y + base.ry * lat };
    };
    for (const rival of race.rivals) {
      const d = dotAt(rival.progress, rival.offset);
      ctx.fillStyle = rival.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 3.2 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(10, 6, 14, 0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const pd = dotAt(race.player.progress, race.player.x);
    ctx.fillStyle = PLAYER_COLOR;
    ctx.beginPath();
    ctx.arc(pd.x, pd.y, 4.6 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8 * u;
    ctx.stroke();
  }

  /** The fire button for pointer drivers: a circle at bottom centre holding the
   *  current item's icon, ringed bright while there is something to fire. */
  function drawItemButton(race, width, height, u, time) {
    const geo = itemButtonGeometry(width, height);
    ctx.save();
    ctx.fillStyle = 'rgba(13, 10, 24, 0.5)';
    ctx.beginPath();
    ctx.arc(geo.x, geo.y, 40 * u, 0, Math.PI * 2);
    ctx.fill();
    if (race.player.item) {
      ctx.strokeStyle = `rgba(255, 217, 138, ${0.65 + 0.3 * Math.sin(time * 5)})`;
      ctx.lineWidth = 2.4 * u;
      ctx.beginPath();
      ctx.arc(geo.x, geo.y, 40 * u, 0, Math.PI * 2);
      ctx.stroke();
      drawItemIcon(race.player.item, geo.x, geo.y - 4 * u, 40 * u);
      label('USE', geo.x, geo.y + 30 * u, 10 * u, '#ffd98a', 'center', 800);
    } else {
      ctx.strokeStyle = 'rgba(255, 220, 160, 0.3)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(geo.x, geo.y, 40 * u, 0, Math.PI * 2);
      ctx.stroke();
      label('ITEM', geo.x, geo.y + 4 * u, 12 * u, 'rgba(232, 221, 207, 0.55)', 'center', 700);
    }
    ctx.restore();
  }

  function drawMessages(race, width, height, u, opts) {
    const cx = width / 2;
    if (opts.title) {
      ctx.fillStyle = 'rgba(16, 8, 20, 0.28)';
      ctx.fillRect(0, height * 0.1, width, height * 0.3);
      label(GAME_TITLE, cx, height * 0.245, 64 * u, '#ffd98a', 'center', 800);
      label('A COASTAL SUNSET GRAND PRIX', cx, height * 0.305, 19 * u, '#ffffff', 'center', 600);
      label(`${TOTAL_LAPS} LAPS · ${race.rivals.length + 1} CARS · ITEMS · A FORK IN THE ROAD`, cx, height * 0.345, 15 * u, '#ffe9c9', 'center', 600);
      ctx.fillStyle = 'rgba(16, 8, 20, 0.38)';
      ctx.fillRect(0, height * 0.6, width, height * 0.19);
      const blink = 0.55 + 0.45 * Math.sin(opts.time * 3.2);
      ctx.globalAlpha = blink;
      label('PRESS ENTER OR TAP TO START', cx, height * 0.66, 22 * u, '#ffffff', 'center', 800);
      ctx.globalAlpha = 1;
      label('ARROWS / WASD — STEER, ACCELERATE, BRAKE', cx, height * 0.705, 13.5 * u, '#ffe9c9', 'center', 600);
      label('SPACE — USE ITEM · GRAB THE GLOWING ORBS · P — PAUSE · M — SOUND', cx, height * 0.735, 13.5 * u, '#ffe9c9', 'center', 600);
      label('AT THE FORK: LEFT FOR THE SHORT SHORE LANE, RIGHT FOR THE WIDE HILL LANE', cx, height * 0.765, 13.5 * u, '#ffe9c9', 'center', 600);
      return;
    }
    if (race.phase === 'countdown') {
      const count = Math.max(1, Math.ceil(race.countdown));
      const pop = 1 + (race.countdown % 1) * 0.25;
      label('GET READY', cx, height * 0.24, 22 * u, '#ffe9c9', 'center', 700);
      label(String(count), cx, height * 0.47, 120 * u * pop, '#ffd98a', 'center', 800);
    } else if (race.phase === 'racing' && race.raceTime < 0.9) {
      label('GO!', cx, height * 0.42, 92 * u, '#8dff7a', 'center', 800);
    } else if (race.phase === 'racing' && race.raceTime - race.lapStart < 2.4 && race.lap > 1) {
      label(race.lap === TOTAL_LAPS ? 'FINAL LAP' : `LAP ${race.lap}`, cx, height * 0.2, 34 * u, '#ffd98a', 'center', 800);
    }
    if (race.phase === 'finished') drawResults(race, width, height, u);
    if (opts.paused) {
      ctx.fillStyle = 'rgba(10, 6, 18, 0.5)';
      ctx.fillRect(0, 0, width, height);
      label('PAUSED', cx, height * 0.5, 54 * u, '#ffffff', 'center', 800);
    }
  }

  function drawResults(race, width, height, u) {
    const pw = 430 * u;
    const ph = 330 * u;
    const px = (width - pw) / 2;
    const py = height * 0.16;
    ctx.fillStyle = 'rgba(10, 6, 18, 0.42)';
    ctx.fillRect(0, 0, width, height);
    panel(px, py, pw, ph, u);
    label('FINISH', width / 2, py + 52 * u, 34 * u, '#ffd98a', 'center', 800);
    const place = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH'][race.finishPosition - 1] ?? `${race.finishPosition}TH`;
    label(`YOU FINISHED ${place} OF ${race.rivals.length + 1}`, width / 2, py + 88 * u, 19 * u, '#ffffff', 'center', 700);
    label(`TOTAL  ${formatTime(race.finalTime)}`, width / 2, py + 128 * u, 24 * u, '#ffffff', 'center', 800);
    race.lapTimes.forEach((lapTime, index) => {
      const best = lapTime === race.bestLapTime;
      label(`LAP ${index + 1}`, px + 70 * u, py + (168 + index * 30) * u, 16 * u, best ? '#8dff7a' : '#e8ddcf', 'left', 600);
      label(formatTime(lapTime), px + pw - 70 * u, py + (168 + index * 30) * u, 16 * u, best ? '#8dff7a' : '#ffffff', 'right', 700);
    });
    label('PRESS ENTER TO RACE AGAIN', width / 2, py + ph - 22 * u, 15 * u, '#ffe9c9', 'center', 700);
  }

  function carOpts(racer, time, isPlayer, input) {
    return {
      brake: isPlayer ? Boolean(input?.brake) : false,
      steer: isPlayer ? racer.steerVisual : 0,
      spinAngle: racer.spin > 0 ? ((SPIN_TIME - racer.spin) / SPIN_TIME) * Math.PI * 2 : 0,
      shield: racer.shield > 0,
      boost: racer.boost > 0,
      flicker: Math.sin(time * 43 + racer.progress * 0.01),
    };
  }

  /** Draw one whole frame. opts: { title, paused, input, time } — time is seconds since boot. */
  function draw(race, dt, opts = {}) {
    const width = canvas.width;
    const height = canvas.height;
    const u = height / 720;
    const horizon = Math.round(height * 0.5);
    const track = race.track;
    const length = track.length;
    const speedPercent = race.player.speed / MAX_SPEED;
    const time = opts.time ?? 0;

    skyOffset += playerSegmentCurve(race) * speedPercent * dt * 0.5;
    duneOffset += playerSegmentCurve(race) * speedPercent * dt * 1.1;
    duneFarOffset += playerSegmentCurve(race) * speedPercent * dt * 0.55;
    drawBackground(race, width, height, horizon, time);

    const cameraZRaw = race.player.progress - PLAYER_Z;
    const camFrame = ((cameraZRaw % length) + length) % length;
    const base = findSegment(track, camFrame);
    const baseFrac = (camFrame - base.index * SEGMENT_LENGTH) / SEGMENT_LENGTH;
    const pSeg = findSegment(track, race.player.progress);
    const pNext = track.segments[(pSeg.index + 1) % track.totalSegments];
    const pFrac = (race.player.progress % SEGMENT_LENGTH) / SEGMENT_LENGTH;
    const cameraY = CAMERA_HEIGHT + lerp(pSeg.y, pNext.y, pFrac);
    const playerWorldX = race.player.x * ROAD_WIDTH;

    let x = 0;
    let dx = -(base.curve * baseFrac);
    let maxY = height;
    const drawn = [];
    for (let n = 0; n < DRAW_DISTANCE; n += 1) {
      const seg = track.segments[(base.index + n) % track.totalSegments];
      const nextSeg = track.segments[(base.index + n + 1) % track.totalSegments];
      seg.proj1 = { worldY: seg.y, worldZ: (base.index + n) * SEGMENT_LENGTH, scale: 0, screenX: 0, screenY: 0, screenW: 0 };
      seg.proj2 = { worldY: nextSeg.y, worldZ: (base.index + n + 1) * SEGMENT_LENGTH, scale: 0, screenX: 0, screenY: 0, screenW: 0 };
      project(seg.proj1, playerWorldX - x, cameraY, camFrame, width, height);
      project(seg.proj2, playerWorldX - x - dx, cameraY, camFrame, width, height);
      x += dx;
      dx += seg.curve;
      seg.clipY = maxY;
      seg.drawn = false;
      const dz = seg.proj1.worldZ - camFrame;
      if (dz <= CAMERA_DEPTH || seg.proj2.screenY >= seg.proj1.screenY || seg.proj2.screenY >= maxY) continue;
      drawSegmentBand(seg, width);
      seg.drawn = true;
      drawn.push(seg);
      maxY = seg.proj1.screenY;
      if (n > DRAW_DISTANCE * 0.5) {
        const fog = ((n / DRAW_DISTANCE - 0.5) / 0.5) * 0.45;
        ctx.fillStyle = `rgba(247, 165, 75, ${fog.toFixed(3)})`;
        ctx.fillRect(0, seg.proj2.screenY, width, seg.proj1.screenY - seg.proj2.screenY + 1);
      }
    }

    // World things grouped by the segment they stand on, for the far-to-near pass:
    // rivals, the item orbs still waiting, the slicks on the road, the seekers flying.
    const bySegment = new Map();
    const group = (index, entry) => {
      if (!bySegment.has(index)) bySegment.set(index, []);
      bySegment.get(index).push(entry);
    };
    for (const rival of race.rivals) {
      const pos = ((rival.progress % length) + length) % length;
      const index = Math.floor(pos / SEGMENT_LENGTH) % track.totalSegments;
      group(index, { kind: 'car', rival, frac: (pos % SEGMENT_LENGTH) / SEGMENT_LENGTH });
    }
    for (const orb of race.items.pickups) {
      if (orb.active) group(orb.segment, { kind: 'pickup', orb });
    }
    for (const slick of race.items.slicks) {
      const pos = ((slick.progress % length) + length) % length;
      group(Math.floor(pos / SEGMENT_LENGTH) % track.totalSegments, { kind: 'slick', slick });
    }
    for (const orb of race.items.orbs) {
      const pos = ((orb.progress % length) + length) % length;
      group(Math.floor(pos / SEGMENT_LENGTH) % track.totalSegments,
        { kind: 'seeker', orb, frac: (pos % SEGMENT_LENGTH) / SEGMENT_LENGTH });
    }

    for (let i = drawn.length - 1; i >= 0; i -= 1) {
      const seg = drawn[i];
      for (const sprite of seg.sprites) drawSprite(seg, sprite, width);
      const things = bySegment.get(seg.index);
      if (!things) continue;
      for (const thing of things) {
        if (thing.kind === 'slick') drawSlick(seg, thing.slick, width);
        else if (thing.kind === 'pickup') drawPickupOrb(seg, thing.orb, width, time);
        else if (thing.kind === 'seeker') drawSeekerOrb(seg, thing.orb, thing.frac, width, time);
      }
      for (const thing of things) {
        if (thing.kind !== 'car') continue;
        const { rival, frac } = thing;
        const scale = lerp(seg.proj1.scale, seg.proj2.scale, frac);
        const carX = lerp(seg.proj1.screenX, seg.proj2.screenX, frac) + rival.offset * lerp(seg.proj1.screenW, seg.proj2.screenW, frac);
        const carY = lerp(seg.proj1.screenY, seg.proj2.screenY, frac);
        const carW = scale * 470 * (width / 2);
        if (carY < -20 || carW < 3) continue;
        if (seg.clipY < carY) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width, seg.clipY + 1);
          ctx.clip();
          drawCar(ctx, carX, carY, carW, rival.color, rival.silhouette, carOpts(rival, time, false, null));
          ctx.restore();
        } else {
          drawCar(ctx, carX, carY, carW, rival.color, rival.silhouette, carOpts(rival, time, false, null));
        }
      }
    }

    drawPlayerCar(race, width, height, opts);
    drawHUD(race, width, height, u);
    if (!opts.title) {
      // The item box and fire button step aside once the results are up.
      if (race.phase !== 'finished') {
        drawItemBox(race, width, u, time);
        drawItemButton(race, width, height, u, time);
        drawBanner(race, width, u);
      }
      drawStandings(race, u);
      drawMinimap(race, width, height, u);
    }
    drawMessages(race, width, height, u, opts);
  }

  function playerSegmentCurve(race) {
    return findSegment(race.track, race.player.progress).curve;
  }

  function drawPlayerCar(race, width, height, opts) {
    const speedPercent = race.player.speed / MAX_SPEED;
    // Speed streaks at the frame edges when the coast road is really moving.
    if (speedPercent > 0.72 && race.phase === 'racing') {
      ctx.strokeStyle = 'rgba(255, 240, 220, 0.16)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i += 1) {
        const side = i % 2 === 0 ? 0 : 1;
        const y = height * (0.55 + ((i * 37) % 40) / 100);
        const len = width * 0.09 * speedPercent;
        const sx = side === 0 ? width * 0.02 : width * 0.98 - len;
        ctx.beginPath();
        ctx.moveTo(sx, y);
        ctx.lineTo(sx + len, y);
        ctx.stroke();
      }
    }
    const bounce = Math.sin(opts.time * 34) * 1.4 * speedPercent;
    let shake = race.offroad && race.player.speed > 20 ? Math.sin(opts.time * 95) * 2.4 : 0;
    if (race.bumped > 0) shake += Math.sin(opts.time * 120) * 1.8;
    const carW = width * 0.3;
    const carX = width / 2 + race.player.x * width * 0.115 + shake;
    const carY = height - height * 0.012 + bounce;
    drawCar(ctx, carX, carY, carW, PLAYER_COLOR, 'coupe', carOpts(race.player, opts.time ?? 0, true, opts.input));
  }

  return { draw };
}
