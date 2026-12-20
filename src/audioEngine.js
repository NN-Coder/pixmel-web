/**
 * Real-time polyphonic Web Audio synthesizer engine for Pixmel Web.
 * Ported from audio_engine.py with Sine, Triangle, and Pluck/Bell waveforms,
 * dynamic polyphony scaling, tanh soft clipping, and lookahead scheduling.
 */

export const WAVEFORM_SINE = "Sine";
export const WAVEFORM_TRIANGLE = "Triangle";
export const WAVEFORM_PLUCK = "Pluck/Bell";
export const WAVEFORMS = Object.freeze([
  WAVEFORM_SINE,
  WAVEFORM_TRIANGLE,
  WAVEFORM_PLUCK,
]);

export function midiToFreq(pitch) {
  return 440 * Math.pow(2, (pitch - 69) / 12);
}

function createTanhCurve(samples = 1024, drive = 1.15) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive);
  }
  return curve;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.shaper = null;

    this.isPlaying = false;
    this.isPaused = false;
    this.loop = true;
    this.bpm = 140;
    this.totalSteps = 64;
    this.waveform = WAVEFORM_PLUCK;

    this.notesByStep = new Map();
    this.activeNodes = new Set();

    this.timerId = null;
    this.scheduleAheadSec = 0.12;
    this.lookaheadMs = 25;

    this.nextStep = 0;
    this.nextStepTime = 0;
    this.anchorTime = 0;
    this.anchorStep = 0;
    this.pausedStep = 0;

    this.onStop = null;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();

      this.shaper = this.ctx.createWaveShaper();
      this.shaper.curve = createTanhCurve(1024, 1.15);
      this.shaper.oversample = "2x";

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.72;

      this.shaper.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  _stepDurationSec() {
    // 16th-note grid: 4 steps per beat
    return 60 / Math.max(20, this.bpm) / 4;
  }

  setSequence(notes, totalSteps, bpm) {
    const grouped = new Map();
    for (const note of notes) {
      const step = Math.round(note.startStep);
      if (!grouped.has(step)) grouped.set(step, []);
      grouped.get(step).push(note);
    }
    this.notesByStep = grouped;
    this.totalSteps = Math.max(1, Math.round(totalSteps));
    this.setBpm(bpm);

    if (this.nextStep >= this.totalSteps) {
      this.nextStep %= this.totalSteps;
    }
  }

  setBpm(bpm) {
    const clamped = Math.max(20, Math.min(300, Number(bpm) || 140));
    if (clamped === this.bpm) return;
    if (this.isPlaying && this.ctx) {
      const current = this.getCurrentStep();
      this.bpm = clamped;
      this.anchorStep = current;
      this.anchorTime = this.ctx.currentTime;
    } else {
      this.bpm = clamped;
    }
  }

  setWaveform(waveform) {
    this.waveform = WAVEFORMS.includes(waveform) ? waveform : WAVEFORM_PLUCK;
  }

  setLoop(enabled) {
    this.loop = Boolean(enabled);
  }

  getCurrentStep() {
    if (!this.isPlaying || !this.ctx) {
      return this.pausedStep;
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.anchorTime);
    const step = this.anchorStep + elapsed / this._stepDurationSec();
    if (this.loop) {
      return step % this.totalSteps;
    }
    return Math.min(this.totalSteps, step);
  }

  async start(fromStep = null) {
    this._ensureContext();
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
    const resumeStep =
      fromStep !== null
        ? Math.max(0, Math.min(this.totalSteps - 1, Math.floor(fromStep)))
        : this.isPaused
          ? Math.max(0, Math.min(this.totalSteps - 1, Math.floor(this.pausedStep)))
          : 0;

    this.stop(true, true);

    const startTime = this.ctx.currentTime + 0.03;
    this.isPlaying = true;
    this.isPaused = false;
    this.pausedStep = resumeStep;
    this.nextStep = resumeStep;
    this.nextStepTime = startTime;
    this.anchorTime = startTime;
    this.anchorStep = resumeStep;

    this.timerId = window.setInterval(() => this._schedulerTick(), this.lookaheadMs);
    this._schedulerTick();
  }

  pause() {
    if (!this.isPlaying) return;
    this.pausedStep = this.getCurrentStep();
    this.isPaused = true;
    this.stop(true, true);
  }

  seekTo(step) {
    const clamped = Math.max(0, Math.min(this.totalSteps - 1, step));
    this.pausedStep = clamped;
    if (this.isPlaying) {
      this.start(clamped);
    }
  }

  seekToStart() {
    this.seekTo(0);
  }

  seekToEnd() {
    const endStep = Math.max(0, this.totalSteps - 1);
    this.pausedStep = endStep;
    if (this.isPlaying) {
      this.stop(false);
      this.pausedStep = endStep;
    }
  }

  stop(silent = false, preservePaused = false) {
    this.isPlaying = false;
    if (!preservePaused) {
      this.isPaused = false;
      this.pausedStep = 0;
    }
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    for (const node of this.activeNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Node may already be stopped.
      }
    }
    this.activeNodes.clear();
    if (!silent && typeof this.onStop === "function") {
      this.onStop();
    }
  }

  _schedulerTick() {
    if (!this.isPlaying || !this.ctx) return;

    const now = this.ctx.currentTime;
    while (this.nextStepTime < now + this.scheduleAheadSec) {
      if (!this.loop && this.nextStep >= this.totalSteps) {
        const remainingMs = Math.max(0, (this.nextStepTime - now) * 1000);
        if (this.timerId !== null) {
          window.clearInterval(this.timerId);
          this.timerId = null;
        }
        window.setTimeout(() => {
          if (this.isPlaying && !this.loop) {
            this.stop(false);
          }
        }, remainingMs + 40);
        return;
      }

      const wrapped = this.nextStep % this.totalSteps;
      this._triggerStep(wrapped, this.nextStepTime);

      const stepDur = this._stepDurationSec();
      this.nextStepTime += stepDur;
      this.nextStep += 1;

      if (this.loop && this.nextStep >= this.totalSteps) {
        this.nextStep = 0;
        this.anchorStep = 0;
        this.anchorTime = this.nextStepTime;
      }
    }
  }

  _triggerStep(step, when) {
    const stepNotes = this.notesByStep.get(step);
    if (!stepNotes || stepNotes.length === 0) return;

    const stepDur = this._stepDurationSec();
    const maxVoices = 24;
    const notesToPlay =
      stepNotes.length > maxVoices
        ? [...stepNotes].sort((a, b) => b.velocity - a.velocity).slice(0, maxVoices)
        : stepNotes;

    const polyScale = 1 / Math.sqrt(Math.max(1, notesToPlay.length));

    for (const note of notesToPlay) {
      const freq = midiToFreq(note.pitch);
      const vel = Math.max(0.05, Math.min(1, note.velocity / 127));
      const dur = Math.max(0.03, note.durationSteps * stepDur);
      const peakGain = vel * polyScale * 0.65;

      this._scheduleVoice(freq, peakGain, when, dur);
    }
  }

  _scheduleVoice(freq, peakGain, when, dur) {
    const ctx = this.ctx;
    const attack = 0.006;
    const release = 0.045;
    const stopAt = when + dur + release;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(peakGain, when + attack);

    if (this.waveform === WAVEFORM_PLUCK) {
      const endLevel = Math.max(0.0001, peakGain * Math.exp(-dur * 3.8));
      env.gain.exponentialRampToValueAtTime(endLevel, when + Math.max(attack + 0.01, dur));
      env.gain.linearRampToValueAtTime(0.0001, stopAt);

      // Fundamental + damped 2nd & 3rd harmonics
      const harmonics = [
        { mult: 1, weight: 0.72, decay: null },
        { mult: 2, weight: 0.2, decay: 8.0 },
        { mult: 3, weight: 0.08, decay: 14.0 },
      ];
      for (const h of harmonics) {
        if (freq * h.mult > ctx.sampleRate * 0.45) continue;
        const osc = ctx.createOscillator();
        const hGain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq * h.mult, when);

        if (h.decay) {
          hGain.gain.setValueAtTime(h.weight, when);
          hGain.gain.exponentialRampToValueAtTime(
            Math.max(0.0001, h.weight * Math.exp(-(dur + release) * h.decay)),
            stopAt
          );
        } else {
          hGain.gain.setValueAtTime(h.weight, when);
        }

        osc.connect(hGain);
        hGain.connect(env);
        this.activeNodes.add(osc);
        osc.onended = () => {
          this.activeNodes.delete(osc);
          osc.disconnect();
          hGain.disconnect();
        };
        osc.start(when);
        osc.stop(stopAt + 0.01);
      }
    } else {
      env.gain.setValueAtTime(peakGain, when + Math.max(attack + 0.005, dur));
      env.gain.linearRampToValueAtTime(0.0001, stopAt);

      const osc = ctx.createOscillator();
      osc.type = this.waveform === WAVEFORM_TRIANGLE ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, when);
      osc.connect(env);

      this.activeNodes.add(osc);
      osc.onended = () => {
        this.activeNodes.delete(osc);
        osc.disconnect();
      };
      osc.start(when);
      osc.stop(stopAt + 0.01);
    }

    env.connect(this.shaper);
  }
}
