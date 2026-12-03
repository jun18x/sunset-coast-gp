// Synthesised sound, no audio files: a two-oscillator engine hum whose pitch follows
// the speedometer, a filtered-noise skid for off-road running and hard slides, and
// short beeps for the countdown. Everything is guarded: if WebAudio is missing or the
// browser refuses it, the game simply stays silent.
import { MAX_SPEED } from './config.js';

export function createAudio() {
  let context = null;
  let engineOsc = null;
  let engineSub = null;
  let engineGain = null;
  let skidGain = null;
  let master = null;
  let muted = false;

  /** Start the engine (needs a user gesture, so main calls this on the first key or tap). */
  function start() {
    if (context) {
      if (context.state === 'suspended') context.resume().catch(() => {});
      return;
    }
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      context = new AudioCtor();
      master = context.createGain();
      master.gain.value = muted ? 0 : 0.9;
      master.connect(context.destination);

      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500;
      engineGain = context.createGain();
      engineGain.gain.value = 0;
      engineOsc = context.createOscillator();
      engineOsc.type = 'sawtooth';
      engineSub = context.createOscillator();
      engineSub.type = 'square';
      engineOsc.connect(filter);
      engineSub.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineSub.start();

      const noiseLength = context.sampleRate;
      const noiseBuffer = context.createBuffer(1, noiseLength, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseLength; i += 1) data[i] = Math.random() * 2 - 1;
      const noise = context.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;
      const bandpass = context.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 750;
      bandpass.Q.value = 0.8;
      skidGain = context.createGain();
      skidGain.gain.value = 0;
      noise.connect(bandpass);
      bandpass.connect(skidGain);
      skidGain.connect(master);
      noise.start();
      audio.filter = filter;
    } catch {
      context = null;
    }
  }

  const audio = {
    filter: null,
    start,
    /** Follow the race: engine pitch and load from speed, skid from sliding and dirt. */
    update(race, input) {
      if (!context || !engineOsc) return;
      const now = context.currentTime;
      const speedPercent = race.player.speed / MAX_SPEED;
      const running = race.phase === 'racing' || race.phase === 'countdown';
      const rpm = running ? 0.25 + speedPercent * 1.1 + (input?.accel ? 0.08 : 0) : 0.15;
      engineOsc.frequency.setTargetAtTime(55 * rpm * 2, now, 0.06);
      engineSub.frequency.setTargetAtTime(55 * rpm, now, 0.06);
      if (audio.filter) audio.filter.frequency.setTargetAtTime(320 + speedPercent * 1100, now, 0.08);
      engineGain.gain.setTargetAtTime(running ? 0.045 + speedPercent * 0.03 : 0.02, now, 0.09);
      const sliding = race.phase === 'racing' && race.player.speed > MAX_SPEED * 0.3 &&
        (race.offroad || Math.abs(input?.steer ?? 0) > 0.85);
      skidGain.gain.setTargetAtTime(sliding ? 0.05 : 0, now, 0.05);
    },
    /** A short square beep: low for 3-2-1, high for GO. */
    beep(final) {
      if (!context || !master) return;
      try {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = 'square';
        osc.frequency.value = final ? 880 : 440;
        gain.gain.setValueAtTime(0.08, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + (final ? 0.42 : 0.16));
        osc.connect(gain);
        gain.connect(master);
        osc.start();
        osc.stop(context.currentTime + (final ? 0.45 : 0.18));
      } catch {
        // A refused beep is only a quieter countdown.
      }
    },
    toggleMute() {
      muted = !muted;
      if (master && context) master.gain.setTargetAtTime(muted ? 0 : 0.9, context.currentTime, 0.03);
      return muted;
    },
  };
  return audio;
}
