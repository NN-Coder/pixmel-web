/**
 * Image-to-MIDI conversion pipeline for Pixmel Web.
 * Ported from the Python desktop app (image_to_midi.py).
 */

/** Standard FL Studio 16 Piano Roll note colors (MIDI channels 0-15 -> FL 1-16). */
export const FL_STUDIO_COLORS = Object.freeze([
  [128, 192, 128], // 1: Classic FL green
  [112, 184, 152], // 2: Mint / seafoam
  [96, 176, 184],  // 3: Cyan-teal
  [104, 160, 212], // 4: Sky blue
  [120, 144, 224], // 5: Periwinkle
  [148, 128, 220], // 6: Lavender
  [184, 120, 208], // 7: Orchid
  [216, 120, 180], // 8: Rose
  [228, 124, 140], // 9: Coral red
  [232, 144, 108], // 10: Peach / orange
  [228, 176, 96],  // 11: Amber / gold
  [212, 204, 96],  // 12: Yellow
  [176, 212, 108], // 13: Lime
  [140, 208, 148], // 14: Sage
  [168, 168, 184], // 15: Cool slate
  [216, 216, 224], // 16: Soft white / silver
]);

export const DEFAULT_CHANNEL_RGB = FL_STUDIO_COLORS[0];

export const NOTE_NAMES = Object.freeze([
  "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
]);

export const SCALES = Object.freeze({
  Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  "Minor Pentatonic": [0, 3, 5, 7, 10],
  "Major Pentatonic": [0, 2, 4, 7, 9],
});

export const EDGE_METHOD_SOBEL = "Sobel (Default)";
export const EDGE_METHOD_CANNY = "Canny (Advanced)";
export const EDGE_METHODS = Object.freeze([
  EDGE_METHOD_SOBEL,
  EDGE_METHOD_CANNY,
]);

export function createDefaultConfig() {
  return {
    gridWidth: 64,
    gridHeight: 48,
    bpm: 140,
    threshold: 40,
    useVelocity: true,
    edgeDetection: false,
    edgeKeepInterior: false,
    edgeMethod: EDGE_METHOD_SOBEL,
    cannyLow: 60,
    cannyHigh: 160,
    mergeRuns: true,
    colorQuantize: true,
    scale: "Chromatic",
    rootNote: 0, // 0=C .. 11=B
    baseMidiNote: 36, // C2
  };
}

/** Return a human-readable note name such as 'C4'. */
export function midiNoteName(pitch) {
  const clamped = Math.max(0, Math.min(127, Math.round(pitch)));
  const octave = Math.floor(clamped / 12) - 1;
  return `${NOTE_NAMES[clamped % 12]}${octave}`;
}

/** Compute perceived luminance (0..255 Float32Array) from RGBA pixel buffer. */
function computeLuminance(rgba, width, height) {
  const len = width * height;
  const lum = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    lum[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return lum;
}

/** Safely sample a luminance pixel with edge clamping. */
function sampleClamped(buf, width, height, x, y) {
  const cx = Math.max(0, Math.min(width - 1, x));
  const cy = Math.max(0, Math.min(height - 1, y));
  return buf[cy * width + cx];
}

/** Compute normalized Sobel edge magnitude (0..255 Float32Array). */
function sobelEdges(luminance, width, height) {
  const mag = new Float32Array(width * height);
  let maxVal = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tl = sampleClamped(luminance, width, height, x - 1, y - 1);
      const tc = sampleClamped(luminance, width, height, x, y - 1);
      const tr = sampleClamped(luminance, width, height, x + 1, y - 1);
      const ml = sampleClamped(luminance, width, height, x - 1, y);
      const mr = sampleClamped(luminance, width, height, x + 1, y);
      const bl = sampleClamped(luminance, width, height, x - 1, y + 1);
      const bc = sampleClamped(luminance, width, height, x, y + 1);
      const br = sampleClamped(luminance, width, height, x + 1, y + 1);

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const m = Math.hypot(gx, gy);
      mag[y * width + x] = m;
      if (m > maxVal) maxVal = m;
    }
  }

  if (maxVal > 0) {
    const scale = 255 / maxVal;
    for (let i = 0; i < mag.length; i++) {
      mag[i] *= scale;
    }
  }
  return mag;
}

/**
 * Pure-JS Canny edge detector (Gaussian 3x3 blur -> Sobel gradients ->
 * non-maximum suppression -> double threshold + hysteresis).
 * Returns Float32Array containing 0 or 255.
 */
function cannyEdges(luminance, width, height, lowThreshold, highThreshold) {
  const low = Math.max(0, Math.min(255, Math.round(lowThreshold)));
  const high = Math.max(low < 255 ? low + 1 : 255, Math.min(255, Math.round(highThreshold)));

  // 1. 3x3 Gaussian smoothing
  const blurred = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum =
        sampleClamped(luminance, width, height, x - 1, y - 1) +
        2 * sampleClamped(luminance, width, height, x, y - 1) +
        sampleClamped(luminance, width, height, x + 1, y - 1) +
        2 * sampleClamped(luminance, width, height, x - 1, y) +
        4 * sampleClamped(luminance, width, height, x, y) +
        2 * sampleClamped(luminance, width, height, x + 1, y) +
        sampleClamped(luminance, width, height, x - 1, y + 1) +
        2 * sampleClamped(luminance, width, height, x, y + 1) +
        sampleClamped(luminance, width, height, x + 1, y + 1);
      blurred[y * width + x] = sum / 16;
    }
  }

  // 2. Gradient magnitude and angle
  const mag = new Float32Array(width * height);
  const angle = new Float32Array(width * height);
  let maxMag = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tl = sampleClamped(blurred, width, height, x - 1, y - 1);
      const tc = sampleClamped(blurred, width, height, x, y - 1);
      const tr = sampleClamped(blurred, width, height, x + 1, y - 1);
      const ml = sampleClamped(blurred, width, height, x - 1, y);
      const mr = sampleClamped(blurred, width, height, x + 1, y);
      const bl = sampleClamped(blurred, width, height, x - 1, y + 1);
      const bc = sampleClamped(blurred, width, height, x, y + 1);
      const br = sampleClamped(blurred, width, height, x + 1, y + 1);

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const m = Math.hypot(gx, gy);
      const idx = y * width + x;
      mag[idx] = m;
      let deg = (Math.atan2(gy, gx) * 180) / Math.PI;
      if (deg < 0) deg += 180;
      angle[idx] = deg;
      if (m > maxMag) maxMag = m;
    }
  }

  if (maxMag > 0) {
    const scale = 255 / maxMag;
    for (let i = 0; i < mag.length; i++) mag[i] *= scale;
  }

  // 3. Non-maximum suppression
  const suppressed = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const deg = angle[idx];
      let n1 = 0;
      let n2 = 0;

      if ((deg >= 0 && deg < 22.5) || (deg >= 157.5 && deg <= 180)) {
        n1 = mag[idx - 1];
        n2 = mag[idx + 1];
      } else if (deg >= 22.5 && deg < 67.5) {
        n1 = mag[(y - 1) * width + (x + 1)];
        n2 = mag[(y + 1) * width + (x - 1)];
      } else if (deg >= 67.5 && deg < 112.5) {
        n1 = mag[(y - 1) * width + x];
        n2 = mag[(y + 1) * width + x];
      } else {
        n1 = mag[(y - 1) * width + (x - 1)];
        n2 = mag[(y + 1) * width + (x + 1)];
      }

      if (mag[idx] >= n1 && mag[idx] >= n2) {
        suppressed[idx] = mag[idx];
      }
    }
  }

  // 4. Double threshold (0 = none, 1 = weak, 2 = strong)
  const edges = new Uint8Array(width * height);
  const stack = [];
  for (let i = 0; i < suppressed.length; i++) {
    if (suppressed[i] >= high) {
      edges[i] = 2;
      stack.push(i);
    } else if (suppressed[i] >= low) {
      edges[i] = 1;
    }
  }

  // 5. Hysteresis tracking
  while (stack.length > 0) {
    const idx = stack.pop();
    const x = idx % width;
    const y = (idx - x) / width;

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (edges[nIdx] === 1) {
          edges[nIdx] = 2;
          stack.push(nIdx);
        }
      }
    }
  }

  const out = new Float32Array(width * height);
  for (let i = 0; i < edges.length; i++) {
    out[i] = edges[i] === 2 ? 255 : 0;
  }
  return out;
}

/**
 * Map RGB pixel to nearest FL Studio 16-color channel (0..15)
 * using perceptual redmean weighted Euclidean distance.
 */
function nearestFlChannel(r, g, b) {
  let bestChannel = 0;
  let bestDist = Infinity;

  for (let ch = 0; ch < 16; ch++) {
    const pr = FL_STUDIO_COLORS[ch][0];
    const pg = FL_STUDIO_COLORS[ch][1];
    const pb = FL_STUDIO_COLORS[ch][2];

    const rmean = 0.5 * (r + pr);
    const dr = r - pr;
    const dg = g - pg;
    const db = b - pb;

    const distSq =
      (2 + rmean / 256) * (dr * dr) +
      4 * (dg * dg) +
      (2 + (255 - rmean) / 256) * (db * db);

    if (distSq < bestDist) {
      bestDist = distSq;
      bestChannel = ch;
    }
  }
  return bestChannel;
}

/** Snap a MIDI pitch to the nearest note in the chosen scale and root. */
export function quantizePitchToScale(pitch, scaleName, rootNote) {
  const intervals = SCALES[scaleName] || SCALES.Chromatic;
  const clamped = Math.max(0, Math.min(127, Math.round(pitch)));
  if (intervals.length === 12) return clamped;

  const root = ((Math.round(rootNote) % 12) + 12) % 12;
  let bestPitch = clamped;
  let bestDist = 999;

  for (let c = Math.max(0, clamped - 6); c <= Math.min(127, clamped + 6); c++) {
    const degree = (((c - root) % 12) + 12) % 12;
    if (intervals.includes(degree)) {
      const dist = Math.abs(c - clamped);
      if (dist < bestDist) {
        bestDist = dist;
        bestPitch = c;
      }
    }
  }
  return bestPitch;
}

/** Map image row index (0=top/high, H-1=bottom/low) to quantized MIDI pitch. */
function buildRowPitches(gridHeight, baseMidiNote, scaleName, rootNote) {
  const pitches = new Array(gridHeight);
  for (let y = 0; y < gridHeight; y++) {
    const invertedY = gridHeight - 1 - y;
    const rawPitch = baseMidiNote + invertedY;
    pitches[y] = quantizePitchToScale(rawPitch, scaleName, rootNote);
  }
  return pitches;
}

/** Merge contiguous active steps with the same (pitch, channel). */
function mergeNoteRuns(notes) {
  if (!notes.length) return [];

  const grouped = new Map();
  for (const note of notes) {
    const key = `${note.pitch}:${note.channel}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(note);
  }

  const merged = [];
  for (const group of grouped.values()) {
    group.sort((a, b) => a.startStep - b.startStep);
    let curStart = group[0].startStep;
    let curEnd = group[0].startStep + group[0].durationSteps;
    let curVel = group[0].velocity;
    const curRgb = group[0].rgb;
    const pitch = group[0].pitch;
    const channel = group[0].channel;

    for (let i = 1; i < group.length; i++) {
      const item = group[i];
      if (item.startStep <= curEnd) {
        curEnd = Math.max(curEnd, item.startStep + item.durationSteps);
        curVel = Math.max(curVel, item.velocity);
      } else {
        merged.push({
          pitch,
          channel,
          startStep: curStart,
          durationSteps: curEnd - curStart,
          velocity: curVel,
          rgb: curRgb,
        });
        curStart = item.startStep;
        curEnd = item.startStep + item.durationSteps;
        curVel = item.velocity;
      }
    }
    merged.push({
      pitch,
      channel,
      startStep: curStart,
      durationSteps: curEnd - curStart,
      velocity: curVel,
      rgb: curRgb,
    });
  }

  merged.sort((a, b) => a.startStep - b.startStep || a.pitch - b.pitch || a.channel - b.channel);
  return merged;
}

/**
 * Resize an HTMLImageElement / ImageBitmap to (gridWidth x gridHeight)
 * using an offscreen canvas with high-quality resampling.
 */
function sampleImageRgba(image, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height).data;
}

/**
 * Fill the interior enclosed by detected edges while keeping the exterior background clear.
 * Uses a 1px dilated edge barrier to seal tiny outline gaps before border flood-filling,
 * then snaps the outer boundary back onto the true detected edges.
 */
export function fillInsideEdges(edgeMask, width, height) {
  const len = width * height;

  // 1. Slightly seal 1px diagonal/orthogonal gaps in the edge outline.
  const barrier = new Uint8Array(len);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (edgeMask[idx] === 0) continue;
      barrier[idx] = 1;
      if (x > 0) barrier[idx - 1] = 1;
      if (x < width - 1) barrier[idx + 1] = 1;
      if (y > 0) barrier[idx - width] = 1;
      if (y < height - 1) barrier[idx + width] = 1;
    }
  }

  // 2. Flood-fill exterior background from image borders through non-barrier pixels.
  const extDil = new Uint8Array(len);
  const queue = [];

  const pushIfBg = (idx) => {
    if (barrier[idx] === 0 && extDil[idx] === 0) {
      extDil[idx] = 1;
      queue.push(idx);
    }
  };

  for (let x = 0; x < width; x++) {
    pushIfBg(x);
    pushIfBg((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    pushIfBg(y * width);
    pushIfBg(y * width + (width - 1));
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) pushIfBg(idx - 1);
    if (x < width - 1) pushIfBg(idx + 1);
    if (y > 0) pushIfBg(idx - width);
    if (y < height - 1) pushIfBg(idx + width);
  }

  // 3. Snap exterior back up to the exact detected edge outline so the object
  //    doesn't bloat by 1px into the background.
  const exterior = new Uint8Array(extDil);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (edgeMask[idx] === 1 || exterior[idx] === 1) continue;
      const touchesExt =
        (x > 0 && extDil[idx - 1] === 1) ||
        (x < width - 1 && extDil[idx + 1] === 1) ||
        (y > 0 && extDil[idx - width] === 1) ||
        (y < height - 1 && extDil[idx + width] === 1);
      if (touchesExt) {
        exterior[idx] = 1;
      }
    }
  }

  // 4. Keep everything that is not exterior background (both the edge outline and interior).
  const filled = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    if (exterior[i] === 0) filled[i] = 1;
  }
  return filled;
}

/** Convert an image into Piano Roll NoteEvents based on config. */
export function imageToNotes(image, config) {
  const width = Math.max(1, Math.round(config.gridWidth));
  const height = Math.max(1, Math.round(config.gridHeight));
  const threshold = Math.max(0, Math.min(255, Math.round(config.threshold)));

  const rgba = sampleImageRgba(image, width, height);
  const luminance = computeLuminance(rgba, width, height);

  let signal;
  let usePositiveEdgeMask = false;
  let keepMask = null;

  if (config.edgeDetection) {
    if (config.edgeMethod === EDGE_METHOD_CANNY) {
      signal = cannyEdges(luminance, width, height, config.cannyLow, config.cannyHigh);
      usePositiveEdgeMask = true;
    } else {
      signal = sobelEdges(luminance, width, height);
    }

    if (config.edgeKeepInterior) {
      const edgeMask = new Uint8Array(width * height);
      for (let i = 0; i < edgeMask.length; i++) {
        const alpha = rgba[i * 4 + 3];
        if (alpha < 128) continue;
        const isEdge = usePositiveEdgeMask ? signal[i] > 0 : signal[i] >= threshold;
        if (isEdge) edgeMask[i] = 1;
      }
      keepMask = fillInsideEdges(edgeMask, width, height);
    }
  } else {
    signal = luminance;
  }

  const rowPitches = buildRowPitches(
    height,
    config.baseMidiNote,
    config.scale,
    config.rootNote
  );

  // Deduplicate notes that collapse onto the same (step, pitch, channel)
  // after scale quantization, keeping the loudest pixel.
  const cellMap = new Map();

  for (let y = 0; y < height; y++) {
    const pitch = rowPitches[y];
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      const alpha = rgba[p + 3];
      if (alpha < 128) continue;

      const active = keepMask
        ? keepMask[idx] === 1
        : usePositiveEdgeMask
          ? signal[idx] > 0
          : signal[idx] >= threshold;
      if (!active) continue;

      const ch = config.colorQuantize
        ? nearestFlChannel(rgba[p], rgba[p + 1], rgba[p + 2])
        : 0;

      const velocity = config.useVelocity
        ? Math.max(24, Math.min(127, Math.round(32 + (luminance[idx] / 255) * 95)))
        : 100;

      const rgb = config.colorQuantize ? FL_STUDIO_COLORS[ch] : DEFAULT_CHANNEL_RGB;
      const key = `${x}:${pitch}:${ch}`;
      const existing = cellMap.get(key);
      if (!existing || velocity > existing.velocity) {
        cellMap.set(key, {
          pitch,
          channel: ch,
          startStep: x,
          durationSteps: 1,
          velocity,
          rgb,
        });
      }
    }
  }

  let notes = Array.from(cellMap.values());
  if (config.mergeRuns) {
    notes = mergeNoteRuns(notes);
  } else {
    notes.sort((a, b) => a.startStep - b.startStep || a.pitch - b.pitch || a.channel - b.channel);
  }

  const minPitch = rowPitches.length ? Math.min(...rowPitches) : config.baseMidiNote;
  const maxPitch = rowPitches.length
    ? Math.max(...rowPitches)
    : config.baseMidiNote + height - 1;

  return {
    notes,
    gridWidth: width,
    gridHeight: height,
    minPitch,
    maxPitch,
  };
}
