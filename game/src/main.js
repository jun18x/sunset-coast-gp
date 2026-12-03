// Boot and the one loop. Two ways in: the game itself (title screen, then the race on a
// fixed 1/60 s step so the physics never depends on the frame rate), or a staged
// screenshot scene when the URL says ?shot=start|play|end&seed=N, which paints the
// scene twice and raises window.__shotReady.
//
// ?seed=N also fixes a normal game's grid, for a reproducible race.
import { STEP, TOTAL_LAPS } from './config.js';
import { createRace, updateRace } from './race.js';
import { createRenderer } from './render.js';
import { ACTION_CONFIRM, ACTION_ITEM, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);

function fitCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

function announce(message) {
  if (status) status.textContent = message;
}

if (shot) {
  const seed = Number.isInteger(seedParam) ? seedParam : 1;
  const scene = stageShot(shot, seed);
  let painted = 0;
  function paint() {
    renderer.draw(scene.race, 0, { title: scene.title, time: 0.6, input: null });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
} else {
  runGame();
}

function runGame() {
  const input = createInput(canvas);
  const audio = createAudio();
  let seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
  let race = createRace(seed);
  let screen = 'title'; // title | race | paused
  let accumulator = 0;
  let last = performance.now();
  let bootTime = last;
  let lastCount = null;

  function startRace() {
    seed = Math.floor(Math.random() * 4294967296);
    race = createRace(seed);
    screen = 'race';
    lastCount = null;
    audio.start();
    announce(`Sunset Coast Grand Prix. ${TOTAL_LAPS} laps.`);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const time = (now - bootTime) / 1000;
    const frameDt = Math.min((now - last) / 1000, MAX_FRAME);
    accumulator += frameDt;
    last = now;

    const actions = input.takeActions();
    if (actions & ACTION_MUTE) audio.toggleMute();
    if (screen === 'title' && (actions & ACTION_CONFIRM)) startRace();
    else if (screen === 'race' && race.phase === 'finished' && (actions & ACTION_CONFIRM)) startRace();
    else if (actions & ACTION_PAUSE) {
      if (screen === 'race') screen = 'paused';
      else if (screen === 'paused') screen = 'race';
    }

    const driving = input.read();
    // Space (or the item button) fires on the next fixed step, inside the race update.
    driving.useItem = screen === 'race' && (actions & ACTION_ITEM) !== 0;
    if (screen === 'race') {
      while (accumulator >= STEP) {
        const before = race.phase === 'countdown' ? Math.ceil(race.countdown) : null;
        updateRace(race, STEP, driving);
        if (before !== null && race.phase === 'countdown' && Math.ceil(race.countdown) !== before) audio.beep(false);
        if (before !== null && race.phase === 'racing') audio.beep(true);
        accumulator -= STEP;
      }
      audio.update(race, driving);
      if (race.phase === 'finished' && lastCount !== 'done') {
        lastCount = 'done';
        announce(`Finished. Position ${race.finishPosition} of ${race.rivals.length + 1}.`);
      }
    } else {
      accumulator = 0;
    }

    renderer.draw(race, screen === 'race' ? frameDt : 0, {
      title: screen === 'title',
      paused: screen === 'paused',
      input: driving,
      time,
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'race' && race.phase === 'racing') screen = 'paused';
  });

  // A quiet handle for automated smoke tests: read the live race, nothing more.
  window.__scgp = { race: () => race };

  announce('Sunset Coast Grand Prix. Press Enter to start.');
  requestAnimationFrame(frame);
}
