/**
 * Offline audio rendering & multi-format export (WAV, OGG, MP3) for Pixmel Web.
 * Renders the exact Piano Roll sequence using OfflineAudioContext so exported
 * audio matches live Web Audio playback (waveform, envelopes, polyphony, tanh).
 */

import { midiToFreq, WAVEFORM_PLUCK, WAVEFORM_TRIANGLE } from "./audioEngine.js";

const SAMPLE_RATE = 44100;
const LAMEJS_CDN = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js";

let lameLoadPromise = null;

function createTanhCurve(samples = 1024, drive = 1.15) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive);
  }
  return curve;
}

/** Render the sequence to an AudioBuffer matching live AudioEngine synthesis. */
export async function renderSequenceToBuffer(notes, totalSteps, bpm, waveform = WAVEFORM_PLUCK) {
  const stepDur = 60 / Math.max(20, Number(bpm) || 140) / 4;
  const tailSec = 0.25;
  const durationSec = Math.max(0.5, totalSteps * stepDur + tailSec);
  const frameCount = Math.ceil(durationSec * SAMPLE_RATE);

  const offlineCtx = new OfflineAudioContext(1, frameCount, SAMPLE_RATE);

  const shaper = offlineCtx.createWaveShaper();
  shaper.curve = createTanhCurve(1024, 1.15);
  shaper.oversample = "2x";

  const masterGain = offlineCtx.createGain();
  masterGain.gain.value = 0.72;

  shaper.connect(masterGain);
  masterGain.connect(offlineCtx.destination);

  // Group notes by startStep for dynamic polyphony gain scaling
  const notesByStep = new Map();
  for (const note of notes) {
    const step = Math.round(note.startStep);
    if (!notesByStep.has(step)) notesByStep.set(step, []);
    notesByStep.get(step).push(note);
  }

  const maxVoices = 24;
  for (const [step, stepNotes] of notesByStep.entries()) {
    const when = step * stepDur;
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

      const attack = 0.006;
      const release = 0.045;
      const stopAt = when + dur + release;

      const env = offlineCtx.createGain();
      env.gain.setValueAtTime(0.0001, when);
      env.gain.linearRampToValueAtTime(peakGain, when + attack);

      if (waveform === WAVEFORM_PLUCK) {
        const endLevel = Math.max(0.0001, peakGain * Math.exp(-dur * 3.8));
        env.gain.exponentialRampToValueAtTime(endLevel, when + Math.max(attack + 0.01, dur));
        env.gain.linearRampToValueAtTime(0.0001, stopAt);

        const harmonics = [
          { mult: 1, weight: 0.72, decay: null },
          { mult: 2, weight: 0.2, decay: 8.0 },
          { mult: 3, weight: 0.08, decay: 14.0 },
        ];
        for (const h of harmonics) {
          if (freq * h.mult > SAMPLE_RATE * 0.45) continue;
          const osc = offlineCtx.createOscillator();
          const hGain = offlineCtx.createGain();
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
          osc.start(when);
          osc.stop(stopAt + 0.01);
        }
      } else {
        env.gain.setValueAtTime(peakGain, when + Math.max(attack + 0.005, dur));
        env.gain.linearRampToValueAtTime(0.0001, stopAt);

        const osc = offlineCtx.createOscillator();
        osc.type = waveform === WAVEFORM_TRIANGLE ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, when);
        osc.connect(env);
        osc.start(when);
        osc.stop(stopAt + 0.01);
      }

      env.connect(shaper);
    }
  }

  return offlineCtx.startRendering();
}

/** Encode an AudioBuffer (mono or stereo) into a 16-bit PCM WAV Blob. */
export function encodeWavBlob(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function loadLameJs() {
  if (window.lamejs && window.lamejs.Mp3Encoder) {
    return Promise.resolve(window.lamejs);
  }
  if (lameLoadPromise) return lameLoadPromise;

  lameLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = LAMEJS_CDN;
    script.async = true;
    script.onload = () => {
      if (window.lamejs && window.lamejs.Mp3Encoder) {
        resolve(window.lamejs);
      } else {
        lameLoadPromise = null;
        reject(new Error("MP3 encoder loaded but Mp3Encoder was unavailable."));
      }
    };
    script.onerror = () => {
      lameLoadPromise = null;
      reject(
        new Error(
          "Could not load the MP3 encoder (offline or blocked). Try exporting as .wav or .mid instead."
        )
      );
    };
    document.head.appendChild(script);
  });

  return lameLoadPromise;
}

function floatToInt16(samples) {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

/** Encode an AudioBuffer to a real 192 kbps MP3 Blob via lamejs. */
export async function encodeMp3Blob(audioBuffer) {
  const lamejs = await loadLameJs();
  const numChannels = Math.min(2, audioBuffer.numberOfChannels);
  const encoder = new lamejs.Mp3Encoder(numChannels, audioBuffer.sampleRate, 192);

  const left = floatToInt16(audioBuffer.getChannelData(0));
  const right = numChannels > 1 ? floatToInt16(audioBuffer.getChannelData(1)) : left;

  const blockSize = 1152;
  const mp3Chunks = [];
  for (let i = 0; i < left.length; i += blockSize) {
    const leftChunk = left.subarray(i, i + blockSize);
    const buf =
      numChannels > 1
        ? encoder.encodeBuffer(leftChunk, right.subarray(i, i + blockSize))
        : encoder.encodeBuffer(leftChunk);
    if (buf.length > 0) mp3Chunks.push(buf);
  }
  const endBuf = encoder.flush();
  if (endBuf.length > 0) mp3Chunks.push(endBuf);

  return new Blob(mp3Chunks, { type: "audio/mpeg" });
}

/** Encode an AudioBuffer to OGG/Opus via MediaRecorder when supported by the browser. */
export async function encodeOggBlob(audioBuffer) {
  if (typeof MediaRecorder === "undefined") {
    throw new Error(
      "This browser does not support OGG recording. Try exporting as .mp3, .wav, or .mid."
    );
  }
  const mimeType = MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")
    ? "audio/ogg;codecs=opus"
    : MediaRecorder.isTypeSupported("audio/ogg")
      ? "audio/ogg"
      : null;

  if (!mimeType) {
    throw new Error(
      "This browser does not support native .ogg encoding. Try exporting as .mp3, .wav, or .mid."
    );
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx({ sampleRate: audioBuffer.sampleRate });
  const dest = ctx.createMediaStreamDestination();
  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(dest);

  const chunks = [];
  const recorder = new MediaRecorder(dest.stream, { mimeType });

  return new Promise((resolve, reject) => {
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      ctx.close().catch(() => {});
      reject(new Error("OGG encoding failed. Try exporting as .wav or .mid."));
    };
    recorder.onstop = () => {
      ctx.close().catch(() => {});
      resolve(new Blob(chunks, { type: "audio/ogg" }));
    };

    recorder.start();
    source.start();
    source.onended = () => {
      setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
      }, 60);
    };
  });
}

const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * Draw the current converted Piano Roll pixel art onto a 1280x720 canvas,
 * optionally overlaying an animated amber playhead line at `playheadStep`.
 */
function drawPianoRollFrame(ctx, width, height, { notes, gridWidth, minPitch, maxPitch }, playheadStep = null) {
  ctx.fillStyle = "#181a1f";
  ctx.fillRect(0, 0, width, height);

  const padX = 48;
  const padY = 44;
  const areaW = width - padX * 2;
  const areaH = height - padY * 2;
  const rows = Math.max(1, maxPitch - minPitch + 1);
  const steps = Math.max(1, gridWidth);

  const cellW = areaW / steps;
  const cellH = areaH / rows;

  // Frame card background
  ctx.fillStyle = "#1c2026";
  drawRoundedRect(ctx, padX - 8, padY - 8, areaW + 16, areaH + 16, 10);
  ctx.fill();
  ctx.strokeStyle = "#2e3440";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Alternating black/white key row shading
  for (let r = 0; r < rows; r++) {
    const pitch = maxPitch - r;
    const y = padY + r * cellH;
    ctx.fillStyle = BLACK_KEYS.has(pitch % 12) ? "#171a1f" : "#1e2229";
    ctx.fillRect(padX, y, areaW, cellH);

    ctx.strokeStyle = "#282d36";
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + areaW, y);
    ctx.stroke();
  }

  // Vertical step/beat/bar lines
  for (let s = 0; s <= steps; s++) {
    const x = padX + s * cellW;
    const isBar = s % 16 === 0;
    const isBeat = s % 4 === 0;
    ctx.strokeStyle = isBar ? "#495261" : isBeat ? "#343b46" : "#242933";
    ctx.lineWidth = isBar ? 1.5 : 0.75;
    ctx.beginPath();
    ctx.moveTo(x, padY);
    ctx.lineTo(x, padY + areaH);
    ctx.stroke();
  }

  // Converted pixel-art notes
  for (const note of notes) {
    const r = maxPitch - note.pitch;
    if (r < 0 || r >= rows) continue;
    const x = padX + note.startStep * cellW + 0.75;
    const y = padY + r * cellH + 0.75;
    const w = Math.max(2.5, note.durationSteps * cellW - 1.5);
    const h = Math.max(2.5, cellH - 1.5);
    const alpha = 0.42 + (note.velocity / 127) * 0.58;
    const [cr, cg, cb] = note.rgb;

    ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(2)})`;
    drawRoundedRect(ctx, x, y, w, h, Math.min(3, h / 3));
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.18 + alpha * 0.16).toFixed(2)})`;
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  // Animated amber playhead line
  if (playheadStep !== null && playheadStep >= 0) {
    const clamped = Math.min(steps, Math.max(0, playheadStep));
    const px = padX + clamped * cellW;
    ctx.save();
    ctx.strokeStyle = "#ffb84d";
    ctx.lineWidth = 3;
    ctx.shadowColor = "#ffb84d";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(px, padY - 4);
    ctx.lineTo(px, padY + areaH + 4);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#ffb84d";
    ctx.beginPath();
    ctx.moveTo(px - 6, padY - 12);
    ctx.lineTo(px + 6, padY - 12);
    ctx.lineTo(px, padY - 2);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Encode an AudioBuffer + static or animated visual into an MP4 video Blob
 * using Canvas captureStream + MediaRecorder when supported by the browser.
 */
export async function encodeMp4Blob(
  audioBuffer,
  { mode = "logo", imageEl = null, rollData = null, bpm = 140 } = {}
) {
  if (typeof MediaRecorder === "undefined") {
    throw new Error(
      "This browser does not support MP4 video recording. Try exporting as .mp3, .wav, or .mid."
    );
  }

  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4",
  ];
  const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    throw new Error(
      "This browser does not support native .mp4 recording. Try Safari or Chrome, or export as .mp3, .wav, or .mid."
    );
  }

  const width = 1280;
  const height = 720;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const isAnimatedRoll = mode === "pixel-animated" && rollData;
  const isStaticRoll = mode === "pixel-static" && rollData;
  const stepDur = 60 / Math.max(20, Number(bpm) || 140) / 4;

  const drawStaticFrame = () => {
    if (isStaticRoll) {
      drawPianoRollFrame(ctx, width, height, rollData, null);
      return;
    }
    ctx.fillStyle = "#181a1f";
    ctx.fillRect(0, 0, width, height);

    if (imageEl) {
      const natW = imageEl.naturalWidth || imageEl.width || 1;
      const natH = imageEl.naturalHeight || imageEl.height || 1;
      const maxW = width * 0.52;
      const maxH = height * 0.62;
      const scale = Math.min(maxW / natW, maxH / natH);
      const drawW = Math.round(natW * scale);
      const drawH = Math.round(natH * scale);
      const dx = Math.round((width - drawW) / 2);
      const dy = Math.round((height - drawH) / 2);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(imageEl, dx, dy, drawW, drawH);
    }
  };

  if (isAnimatedRoll) {
    drawPianoRollFrame(ctx, width, height, rollData, 0);
  } else {
    drawStaticFrame();
  }

  const videoStream = canvas.captureStream(isAnimatedRoll ? 30 : 15);
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AudioCtx({ sampleRate: audioBuffer.sampleRate });
  const dest = audioCtx.createMediaStreamDestination();
  const source = audioCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(dest);

  const combined = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const chunks = [];
  const recorder = new MediaRecorder(combined, {
    mimeType,
    videoBitsPerSecond: isAnimatedRoll ? 2_200_000 : 1_200_000,
    audioBitsPerSecond: 192_000,
  });

  let rafId = null;
  let paintTimer = null;
  let startTime = 0;

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (paintTimer !== null) window.clearInterval(paintTimer);
      videoStream.getTracks().forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
    };

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      cleanup();
      reject(new Error("MP4 encoding failed. Try exporting as .mp3, .wav, or .mid."));
    };
    recorder.onstop = () => {
      cleanup();
      resolve(new Blob(chunks, { type: "video/mp4" }));
    };

    recorder.start(250);
    startTime = audioCtx.currentTime;
    source.start();

    if (isAnimatedRoll) {
      const renderLoop = () => {
        if (recorder.state !== "recording") return;
        const elapsed = Math.max(0, audioCtx.currentTime - startTime);
        const step = Math.min(rollData.gridWidth, elapsed / stepDur);
        drawPianoRollFrame(ctx, width, height, rollData, step);
        rafId = window.requestAnimationFrame(renderLoop);
      };
      rafId = window.requestAnimationFrame(renderLoop);
    } else {
      paintTimer = window.setInterval(drawStaticFrame, 250);
    }

    source.onended = () => {
      setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
      }, 100);
    };
  });
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportAudioFile({
  notes,
  totalSteps,
  bpm,
  waveform,
  format,
  baseName,
  videoMode = "logo",
  videoImage = null,
  rollData = null,
}) {
  const buffer = await renderSequenceToBuffer(notes, totalSteps, bpm, waveform);
  let blob;
  if (format === "wav") {
    blob = encodeWavBlob(buffer);
  } else if (format === "mp3") {
    blob = await encodeMp3Blob(buffer);
  } else if (format === "ogg") {
    blob = await encodeOggBlob(buffer);
  } else if (format === "mp4") {
    blob = await encodeMp4Blob(buffer, {
      mode: videoMode,
      imageEl: videoImage,
      rollData,
      bpm,
    });
  } else {
    throw new Error(`Unsupported export format: ${format}`);
  }
  triggerBlobDownload(blob, `${baseName}.${format}`);
}
