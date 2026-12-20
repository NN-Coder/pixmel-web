import { AudioEngine, WAVEFORM_PLUCK, WAVEFORMS } from "./audioEngine.js";
import { exportAudioFile } from "./audioExport.js";
import {
  EDGE_METHOD_CANNY,
  EDGE_METHODS,
  NOTE_NAMES,
  SCALES,
  createDefaultConfig,
  imageToNotes,
  midiNoteName,
} from "./imageToMidi.js";
import { downloadMidi } from "./midiExport.js";

const COLORS = {
  bgCanvas: "#1c2026",
  rowDark: "#171a1f",
  rowLight: "#1e2229",
  gridLine: "#282d36",
  gridBeat: "#343b46",
  gridBar: "#495261",
  rulerBg: "#191c22",
  keyWhite: "#e4e7ec",
  keyBlack: "#1b1e24",
  keyBorder: "#2a2f3a",
  playhead: "#ffb84d",
  textMuted: "#8c95a6",
};

const BLACK_KEY_INDICES = new Set([1, 3, 6, 8, 10]);
const KEY_WIDTH = 56;
const RULER_HEIGHT = 24;
const MIN_ZOOM = 8;
const MAX_ZOOM = 28;
const DEFAULT_ZOOM = 14;

const state = {
  config: createDefaultConfig(),
  waveform: WAVEFORM_PLUCK,
  loop: true,
  zoom: DEFAULT_ZOOM,
  image: null,
  imageName: "",
  result: { notes: [], gridWidth: 64, gridHeight: 48, minPitch: 36, maxPitch: 83 },
  playheadStep: 0,
  isDraggingPlayhead: false,
  rafId: null,
};

const audio = new AudioEngine();
audio.onStop = () => {
  state.playheadStep = audio.getCurrentStep();
  stopAnimationLoop();
  syncTransportButtons();
  renderPianoRoll();
};

const el = {
  fileInput: document.getElementById("fileInput"),
  loadBtn: document.getElementById("loadBtn"),
  emptyLoadBtn: document.getElementById("emptyLoadBtn"),
  demoBtn: document.getElementById("demoBtn"),
  exportBtn: document.getElementById("exportBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  resetBtn: document.getElementById("resetBtn"),

  startBtn: document.getElementById("startBtn"),
  playPauseBtn: document.getElementById("playPauseBtn"),
  endBtn: document.getElementById("endBtn"),
  playIcon: document.getElementById("playIcon"),
  pauseIcon: document.getElementById("pauseIcon"),

  previewCanvas: document.getElementById("previewCanvas"),
  previewPlaceholder: document.getElementById("previewPlaceholder"),
  fileName: document.getElementById("fileName"),
  noteStats: document.getElementById("noteStats"),

  gridWidth: document.getElementById("gridWidth"),
  gridWidthVal: document.getElementById("gridWidthVal"),
  gridHeight: document.getElementById("gridHeight"),
  gridHeightVal: document.getElementById("gridHeightVal"),
  bpm: document.getElementById("bpm"),
  bpmVal: document.getElementById("bpmVal"),

  sobelThresholdGroup: document.getElementById("sobelThresholdGroup"),
  cannyThresholdGroup: document.getElementById("cannyThresholdGroup"),
  threshold: document.getElementById("threshold"),
  thresholdVal: document.getElementById("thresholdVal"),
  thresholdLabel: document.getElementById("thresholdLabel"),
  cannyLow: document.getElementById("cannyLow"),
  cannyLowVal: document.getElementById("cannyLowVal"),
  cannyHigh: document.getElementById("cannyHigh"),
  cannyHighVal: document.getElementById("cannyHighVal"),

  edgeDetection: document.getElementById("edgeDetection"),
  edgeSuboptions: document.getElementById("edgeSuboptions"),
  edgeKeepInterior: document.getElementById("edgeKeepInterior"),
  useVelocity: document.getElementById("useVelocity"),
  mergeRuns: document.getElementById("mergeRuns"),
  colorQuantize: document.getElementById("colorQuantize"),

  scale: document.getElementById("scale"),
  rootNote: document.getElementById("rootNote"),
  waveform: document.getElementById("waveform"),
  zoomOutBtn: document.getElementById("zoomOutBtn"),
  zoomInBtn: document.getElementById("zoomInBtn"),
  zoomReadout: document.getElementById("zoomReadout"),
  loopPlayback: document.getElementById("loopPlayback"),

  dropZone: document.getElementById("dropZone"),
  rollScroll: document.getElementById("rollScroll"),
  keysCanvas: document.getElementById("pianoKeysCanvas"),
  canvas: document.getElementById("pianoRollCanvas"),
  emptyState: document.getElementById("emptyState"),
  tooltip: document.getElementById("tooltip"),

  loadModal: document.getElementById("loadModal"),
  loadCloseBtn: document.getElementById("loadCloseBtn"),
  loadCancelBtn: document.getElementById("loadCancelBtn"),
  loadBrowseBtn: document.getElementById("loadBrowseBtn"),
  pasteImageBtn: document.getElementById("pasteImageBtn"),
  modalDropzone: document.getElementById("modalDropzone"),
  loadError: document.getElementById("loadError"),

  exportModal: document.getElementById("exportModal"),
  exportCloseBtn: document.getElementById("exportCloseBtn"),
  exportCancelBtn: document.getElementById("exportCancelBtn"),
  exportConfirmBtn: document.getElementById("exportConfirmBtn"),
  exportFilename: document.getElementById("exportFilename"),
  exportFormat: document.getElementById("exportFormat"),
  exportVideoImageField: document.getElementById("exportVideoImageField"),
  exportVideoImage: document.getElementById("exportVideoImage"),
  exportHint: document.getElementById("exportHint"),
  exportMeta: document.getElementById("exportMeta"),
  exportError: document.getElementById("exportError"),

  settingsModal: document.getElementById("settingsModal"),
  edgeMethod: document.getElementById("edgeMethod"),
  settingsResetBtn: document.getElementById("settingsResetBtn"),
  settingsCancelBtn: document.getElementById("settingsCancelBtn"),
  settingsApplyBtn: document.getElementById("settingsApplyBtn"),
};

const customSelectUpdaters = [];

function enhanceSelect(selectEl) {
  selectEl.classList.add("native-select-hidden");
  selectEl.tabIndex = -1;

  const wrapper = document.createElement("div");
  wrapper.className = "custom-select";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "custom-select-trigger";
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");

  const label = document.createElement("span");
  label.className = "custom-select-label";

  const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  chevron.setAttribute("viewBox", "0 0 12 12");
  chevron.setAttribute("fill", "none");
  chevron.classList.add("custom-select-chevron");
  chevron.innerHTML =
    '<path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';

  trigger.appendChild(label);
  trigger.appendChild(chevron);

  const menu = document.createElement("div");
  menu.className = "custom-select-menu";
  menu.setAttribute("role", "listbox");

  const sync = () => {
    const selectedOpt = selectEl.options[selectEl.selectedIndex];
    label.textContent = selectedOpt ? selectedOpt.textContent : "";
    menu.innerHTML = "";
    Array.from(selectEl.options).forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "custom-select-option";
      btn.setAttribute("role", "option");
      const isSelected = opt.value === selectEl.value;
      btn.setAttribute("aria-selected", String(isSelected));
      if (isSelected) btn.classList.add("selected");
      btn.textContent = opt.textContent;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectEl.value !== opt.value) {
          selectEl.value = opt.value;
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        }
        wrapper.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
        sync();
      });
      menu.appendChild(btn);
    });
  };

  const close = () => {
    wrapper.classList.remove("open");
    trigger.setAttribute("aria-expanded", "false");
  };

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    const wasOpen = wrapper.classList.contains("open");
    document.querySelectorAll(".custom-select.open").forEach((node) => {
      node.classList.remove("open");
      const t = node.querySelector(".custom-select-trigger");
      if (t) t.setAttribute("aria-expanded", "false");
    });
    if (!wasOpen) {
      const rect = trigger.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      wrapper.classList.toggle("open-up", spaceBelow < 210 && rect.top > spaceBelow);
      wrapper.classList.add("open");
      trigger.setAttribute("aria-expanded", "true");
    }
  });

  selectEl.parentNode.insertBefore(wrapper, selectEl);
  wrapper.appendChild(trigger);
  wrapper.appendChild(menu);
  wrapper.appendChild(selectEl);

  sync();
  customSelectUpdaters.push({ sync, close });
}

function syncAllCustomSelects() {
  customSelectUpdaters.forEach((item) => item.sync());
}

function closeAllCustomSelects() {
  customSelectUpdaters.forEach((item) => item.close());
}

function populateSelects() {
  for (const name of Object.keys(SCALES)) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    el.scale.appendChild(opt);
  }
  NOTE_NAMES.forEach((name, idx) => {
    const opt = document.createElement("option");
    opt.value = String(idx);
    opt.textContent = name;
    el.rootNote.appendChild(opt);
  });
  for (const wf of WAVEFORMS) {
    const opt = document.createElement("option");
    opt.value = wf;
    opt.textContent = wf;
    el.waveform.appendChild(opt);
  }
  for (const method of EDGE_METHODS) {
    const opt = document.createElement("option");
    opt.value = method;
    opt.textContent = method;
    el.edgeMethod.appendChild(opt);
  }

  enhanceSelect(el.scale);
  enhanceSelect(el.rootNote);
  enhanceSelect(el.waveform);
  enhanceSelect(el.edgeMethod);
  enhanceSelect(el.exportFormat);
  enhanceSelect(el.exportVideoImage);
}

function updateSliderFill(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const val = Number(input.value || 0);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty("--fill", `${pct.toFixed(2)}%`);
}

function updateAllSliderFills() {
  document.querySelectorAll('input[type="range"]').forEach(updateSliderFill);
}

function syncZoomUi() {
  const pct = Math.round((state.zoom / DEFAULT_ZOOM) * 100);
  el.zoomReadout.textContent = `${pct}%`;
  el.zoomOutBtn.disabled = state.zoom <= MIN_ZOOM;
  el.zoomInBtn.disabled = state.zoom >= MAX_ZOOM;
}

function setZoom(nextZoom, anchorClientX = null, anchorClientY = null) {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom)));
  if (clamped === state.zoom) return;

  const oldMetrics = getLayoutMetrics();
  const scrollRect = el.rollScroll.getBoundingClientRect();

  const ax =
    anchorClientX !== null
      ? Math.max(KEY_WIDTH, anchorClientX - scrollRect.left) - KEY_WIDTH
      : Math.max(0, (scrollRect.width - KEY_WIDTH) / 2);
  const ay =
    anchorClientY !== null ? anchorClientY - scrollRect.top : scrollRect.height / 2;

  const contentX = el.rollScroll.scrollLeft + ax;
  const contentY = el.rollScroll.scrollTop + ay;
  const stepAtAnchor = contentX / oldMetrics.cellW;
  const rowAtAnchor = (contentY - RULER_HEIGHT) / oldMetrics.cellH;

  state.zoom = clamped;
  syncZoomUi();
  renderPianoRoll();

  const newMetrics = getLayoutMetrics();
  el.rollScroll.scrollLeft = Math.max(0, stepAtAnchor * newMetrics.cellW - ax);
  el.rollScroll.scrollTop = Math.max(0, RULER_HEIGHT + rowAtAnchor * newMetrics.cellH - ay);
}

function syncControlsFromState() {
  const c = state.config;
  el.gridWidth.value = String(c.gridWidth);
  el.gridWidthVal.textContent = String(c.gridWidth);
  el.gridHeight.value = String(c.gridHeight);
  el.gridHeightVal.textContent = String(c.gridHeight);
  el.bpm.value = String(c.bpm);
  el.bpmVal.textContent = String(c.bpm);

  el.threshold.value = String(c.threshold);
  el.thresholdVal.textContent = String(c.threshold);
  el.cannyLow.value = String(c.cannyLow);
  el.cannyLowVal.textContent = String(c.cannyLow);
  el.cannyHigh.value = String(c.cannyHigh);
  el.cannyHighVal.textContent = String(c.cannyHigh);

  const isCanny = c.edgeMethod === EDGE_METHOD_CANNY;
  el.sobelThresholdGroup.hidden = isCanny;
  el.cannyThresholdGroup.hidden = !isCanny;
  el.thresholdLabel.textContent = c.edgeDetection ? "Edge Cutoff" : "Brightness Cutoff";

  el.edgeDetection.checked = c.edgeDetection;
  el.edgeKeepInterior.checked = c.edgeKeepInterior;
  el.edgeKeepInterior.disabled = !c.edgeDetection;
  el.edgeSuboptions.classList.toggle("disabled", !c.edgeDetection);

  el.useVelocity.checked = c.useVelocity;
  el.mergeRuns.checked = c.mergeRuns;
  el.colorQuantize.checked = c.colorQuantize;
  el.scale.value = c.scale;
  el.rootNote.value = String(c.rootNote);
  el.waveform.value = state.waveform;
  el.loopPlayback.checked = state.loop;

  syncZoomUi();
  updateAllSliderFills();
  syncAllCustomSelects();
}

function syncTransportButtons() {
  const hasNotes = state.result.notes.length > 0;
  el.startBtn.disabled = !hasNotes;
  el.playPauseBtn.disabled = !hasNotes;
  el.endBtn.disabled = !hasNotes;
  el.exportBtn.disabled = !hasNotes;

  const playing = audio.isPlaying;
  el.playPauseBtn.classList.toggle("playing", playing);
  el.playPauseBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
}

function recompute() {
  if (!state.image) {
    state.result = {
      notes: [],
      gridWidth: state.config.gridWidth,
      gridHeight: state.config.gridHeight,
      minPitch: state.config.baseMidiNote,
      maxPitch: state.config.baseMidiNote + state.config.gridHeight - 1,
    };
    el.noteStats.textContent = "0 notes";
    syncTransportButtons();
    renderPianoRoll();
    return;
  }

  state.result = imageToNotes(state.image, state.config);
  const count = state.result.notes.length;
  el.noteStats.textContent = `${count} ${count === 1 ? "note" : "notes"}`;

  audio.setSequence(state.result.notes, state.result.gridWidth, state.config.bpm);
  syncTransportButtons();
  renderPreview();
  renderPianoRoll();
}

function renderPreview() {
  const ctx = el.previewCanvas.getContext("2d");
  const w = el.previewCanvas.width;
  const h = el.previewCanvas.height;
  ctx.clearRect(0, 0, w, h);

  if (!state.image) {
    el.previewPlaceholder.hidden = false;
    return;
  }
  el.previewPlaceholder.hidden = true;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(state.image, 0, 0, w, h);
}

function getLayoutMetrics() {
  const { gridWidth, minPitch, maxPitch } = state.result;
  const rows = Math.max(1, maxPitch - minPitch + 1);
  const cellW = state.zoom;
  const cellH = Math.max(8, Math.round(state.zoom * 0.92));
  const width = gridWidth * cellW;
  const height = RULER_HEIGHT + rows * cellH;
  return { rows, cellW, cellH, width, height, minPitch, maxPitch, gridWidth };
}

function renderPianoKeys(metrics) {
  const { rows, cellH, height, maxPitch } = metrics;
  const dpr = window.devicePixelRatio || 1;

  if (
    el.keysCanvas.width !== Math.round(KEY_WIDTH * dpr) ||
    el.keysCanvas.height !== Math.round(height * dpr)
  ) {
    el.keysCanvas.width = Math.round(KEY_WIDTH * dpr);
    el.keysCanvas.height = Math.round(height * dpr);
    el.keysCanvas.style.width = `${KEY_WIDTH}px`;
    el.keysCanvas.style.height = `${height}px`;
  }

  const ctx = el.keysCanvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Corner ruler header
  ctx.fillStyle = COLORS.rulerBg;
  ctx.fillRect(0, 0, KEY_WIDTH, RULER_HEIGHT);

  ctx.textBaseline = "middle";
  for (let r = 0; r < rows; r++) {
    const pitch = maxPitch - r;
    const y = RULER_HEIGHT + r * cellH;
    const isBlack = BLACK_KEY_INDICES.has(pitch % 12);
    const isC = pitch % 12 === 0;

    ctx.fillStyle = isBlack ? COLORS.keyBlack : COLORS.keyWhite;
    ctx.fillRect(0, y, KEY_WIDTH, cellH);

    ctx.strokeStyle = COLORS.keyBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y + cellH - 0.5);
    ctx.lineTo(KEY_WIDTH, y + cellH - 0.5);
    ctx.stroke();

    if (isC || cellH >= 14) {
      ctx.fillStyle = isBlack ? "#9aa3b2" : "#1c2026";
      ctx.font = isC
        ? "700 10px -apple-system, BlinkMacSystemFont, sans-serif"
        : "500 9px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(midiNoteName(pitch), KEY_WIDTH - 6, y + cellH / 2 + 0.5);
      ctx.textAlign = "left";
    }
  }

  // Ruler + right edge dividers
  ctx.strokeStyle = COLORS.gridBar;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, RULER_HEIGHT + 0.5);
  ctx.lineTo(KEY_WIDTH, RULER_HEIGHT + 0.5);
  ctx.moveTo(KEY_WIDTH - 0.5, 0);
  ctx.lineTo(KEY_WIDTH - 0.5, height);
  ctx.stroke();
}

function renderPianoRoll() {
  const metrics = getLayoutMetrics();
  renderPianoKeys(metrics);

  const { rows, cellW, cellH, width, height, maxPitch, gridWidth } = metrics;
  const dpr = window.devicePixelRatio || 1;

  if (
    el.canvas.width !== Math.round(width * dpr) ||
    el.canvas.height !== Math.round(height * dpr)
  ) {
    el.canvas.width = Math.round(width * dpr);
    el.canvas.height = Math.round(height * dpr);
    el.canvas.style.width = `${width}px`;
    el.canvas.style.height = `${height}px`;
  }

  const ctx = el.canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Background rows
  ctx.fillStyle = COLORS.bgCanvas;
  ctx.fillRect(0, 0, width, height);

  for (let r = 0; r < rows; r++) {
    const pitch = maxPitch - r;
    const y = RULER_HEIGHT + r * cellH;
    const isBlack = BLACK_KEY_INDICES.has(pitch % 12);
    ctx.fillStyle = isBlack ? COLORS.rowDark : COLORS.rowLight;
    ctx.fillRect(0, y, width, cellH);

    ctx.strokeStyle = COLORS.gridLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
    ctx.stroke();
  }

  // Ruler background
  ctx.fillStyle = COLORS.rulerBg;
  ctx.fillRect(0, 0, width, RULER_HEIGHT);

  ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textBaseline = "middle";

  for (let step = 0; step <= gridWidth; step++) {
    const x = step * cellW + 0.5;
    const isBar = step % 16 === 0;
    const isBeat = step % 4 === 0;

    ctx.strokeStyle = isBar
      ? COLORS.gridBar
      : isBeat
        ? COLORS.gridBeat
        : COLORS.gridLine;
    ctx.lineWidth = isBar ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, RULER_HEIGHT);
    ctx.lineTo(x, height);
    ctx.stroke();

    if (isBar && step < gridWidth) {
      const barNum = Math.floor(step / 16) + 1;
      ctx.fillStyle = COLORS.textMuted;
      ctx.fillText(String(barNum), x + 4, RULER_HEIGHT / 2);
    }
  }

  // Ruler bottom divider
  ctx.strokeStyle = COLORS.gridBar;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, RULER_HEIGHT + 0.5);
  ctx.lineTo(width, RULER_HEIGHT + 0.5);
  ctx.stroke();

  // Notes
  for (const note of state.result.notes) {
    const r = maxPitch - note.pitch;
    if (r < 0 || r >= rows) continue;
    const x = note.startStep * cellW + 0.75;
    const y = RULER_HEIGHT + r * cellH + 0.75;
    const w = Math.max(3, note.durationSteps * cellW - 1.5);
    const h = Math.max(3, cellH - 1.5);

    const alpha = 0.42 + (note.velocity / 127) * 0.58;
    const [cr, cg, cb] = note.rgb;

    ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(2)})`;
    roundRect(ctx, x, y, w, h, Math.min(3, h / 3));
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.18 + alpha * 0.16).toFixed(2)})`;
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  // Playhead (always visible when notes exist, including step 0)
  if (state.result.notes.length > 0) {
    const px = Math.max(1, state.playheadStep * cellW);
    ctx.save();
    ctx.strokeStyle = COLORS.playhead;
    ctx.lineWidth = 2;
    ctx.shadowColor = COLORS.playhead;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(px, RULER_HEIGHT);
    ctx.lineTo(px, height);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = COLORS.playhead;
    const capX = Math.max(5, Math.min(width - 5, px));
    ctx.beginPath();
    ctx.moveTo(capX - 5, RULER_HEIGHT - 8);
    ctx.lineTo(capX + 5, RULER_HEIGHT - 8);
    ctx.lineTo(px, RULER_HEIGHT);
    ctx.closePath();
    ctx.fill();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function startAnimationLoop() {
  if (state.rafId !== null) return;
  const tick = () => {
    if (!audio.isPlaying) {
      state.rafId = null;
      return;
    }
    state.playheadStep = audio.getCurrentStep();
    renderPianoRoll();
    state.rafId = window.requestAnimationFrame(tick);
  };
  state.rafId = window.requestAnimationFrame(tick);
}

function stopAnimationLoop() {
  if (state.rafId !== null) {
    window.cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
}

async function togglePlayPause() {
  if (!state.result.notes.length) return;
  if (audio.isPlaying) {
    audio.pause();
    state.playheadStep = audio.getCurrentStep();
    stopAnimationLoop();
    syncTransportButtons();
    renderPianoRoll();
  } else {
    audio.setSequence(state.result.notes, state.result.gridWidth, state.config.bpm);
    await audio.start();
    syncTransportButtons();
    startAnimationLoop();
  }
}

function jumpToStart() {
  if (!state.result.notes.length) return;
  audio.seekToStart();
  state.playheadStep = 0;
  el.rollScroll.scrollLeft = 0;
  syncTransportButtons();
  renderPianoRoll();
}

function jumpToEnd() {
  if (!state.result.notes.length) return;
  audio.seekToEnd();
  state.playheadStep = Math.max(0, state.result.gridWidth - 1);
  stopAnimationLoop();
  el.rollScroll.scrollLeft = el.rollScroll.scrollWidth;
  syncTransportButtons();
  renderPianoRoll();
}

function loadImageFile(file) {
  if (!file || !file.type.startsWith("image/")) {
    showLoadError("Please choose a valid image file (PNG, JPG, WEBP, or GIF).");
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    state.image = img;
    state.imageName = file.name || "pasted-image.png";
    el.fileName.textContent = state.imageName;
    el.emptyState.hidden = true;
    closeLoadModal();
    recompute();
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    showLoadError("Could not read that image. Try another file.");
  };
  img.src = url;
}

function showLoadError(msg) {
  el.loadError.textContent = msg;
  el.loadError.hidden = false;
}

function clearLoadError() {
  el.loadError.hidden = true;
  el.loadError.textContent = "";
}

function openLoadModal() {
  clearLoadError();
  el.loadModal.hidden = false;
}

function closeLoadModal() {
  el.loadModal.hidden = true;
  el.modalDropzone.classList.remove("drag-over");
  clearLoadError();
}

function updateExportHint() {
  const fmt = el.exportFormat.value;
  const stepDur = 60 / Math.max(20, state.config.bpm) / 4;
  const durationSec = (state.result.gridWidth * stepDur).toFixed(1);
  el.exportVideoImageField.hidden = fmt !== "mp4";
  el.exportVideoImageField.style.display = fmt === "mp4" ? "" : "none";

  if (fmt === "mid") {
    el.exportHint.textContent =
      "Multi-channel MIDI file ready to drag into FL Studio's Piano Roll.";
    el.exportMeta.textContent = `${state.result.notes.length} notes · ${state.config.bpm} BPM`;
  } else if (fmt === "mp4") {
    el.exportHint.textContent =
      "1280×720 MP4 video with a static image playing your melody in real time as it encodes.";
    el.exportMeta.textContent = `~${durationSec}s · 720p MP4`;
  } else if (fmt === "mp3") {
    el.exportHint.textContent =
      "Compressed MP3 audio rendered using your current sound and tempo.";
    el.exportMeta.textContent = `~${durationSec}s · ${state.config.bpm} BPM`;
  } else if (fmt === "ogg") {
    el.exportHint.textContent =
      "Compact OGG/Opus audio recorded directly in your browser (if supported).";
    el.exportMeta.textContent = `~${durationSec}s · ${state.config.bpm} BPM`;
  } else {
    el.exportHint.textContent =
      "Lossless 16-bit PCM WAV audio rendered offline at 44.1 kHz.";
    el.exportMeta.textContent = `~${durationSec}s · 44.1 kHz`;
  }
}

function loadStaticImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the Pixmel logo image."));
    img.src = src;
  });
}

function openExportModal() {
  if (!state.result.notes.length) return;
  const base = state.imageName
    ? state.imageName.replace(/\.[^.]+$/, "")
    : "pixmel";
  el.exportFilename.value = base;
  el.exportFormat.value = "mp3";
  el.exportVideoImage.value = "logo";
  el.exportError.hidden = true;
  el.exportError.textContent = "";
  el.exportConfirmBtn.disabled = false;
  el.exportConfirmBtn.textContent = "Download";
  syncAllCustomSelects();
  updateExportHint();
  el.exportModal.hidden = false;
}

function closeExportModal() {
  el.exportModal.hidden = true;
  el.exportError.hidden = true;
  el.exportConfirmBtn.disabled = false;
  el.exportConfirmBtn.textContent = "Download";
}

function anyModalOpen() {
  return (
    !el.loadModal.hidden ||
    !el.exportModal.hidden ||
    !el.settingsModal.hidden
  );
}

function loadDemoArt() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 48;
  const ctx = c.getContext("2d");

  ctx.clearRect(0, 0, 64, 48);

  const grad = ctx.createLinearGradient(0, 6, 0, 42);
  grad.addColorStop(0, "#ffcf5c");
  grad.addColorStop(0.5, "#ff7a66");
  grad.addColorStop(1, "#7b61ff");

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(32, 22, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = "destination-out";
  for (let y = 20; y < 34; y += 3) {
    ctx.fillRect(18, y, 28, 1);
  }
  ctx.globalCompositeOperation = "source-over";

  ctx.fillStyle = "#52d1a0";
  for (let x = 0; x < 64; x++) {
    const y = Math.round(35 - Math.sin(x * 0.19) * 5 - Math.cos(x * 0.08) * 3);
    ctx.fillRect(x, y, 1, 2);
  }

  ctx.fillStyle = "#5ba4f5";
  for (let x = 0; x < 64; x += 2) {
    const y = Math.round(41 - Math.abs(Math.sin(x * 0.15)) * 4);
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.fillStyle = "#ffffff";
  [[6, 8], [14, 12], [22, 6], [42, 7], [51, 13], [58, 9]].forEach(([sx, sy]) => {
    ctx.fillRect(sx, sy, 2, 2);
  });

  const img = new Image();
  img.onload = () => {
    state.image = img;
    state.imageName = "demo-synthwave.png";
    el.fileName.textContent = state.imageName;
    el.emptyState.hidden = true;
    recompute();
  };
  img.src = c.toDataURL("image/png");
}

function handleHover(event) {
  const rect = el.canvas.getBoundingClientRect();
  const mx = event.clientX - rect.left;
  const my = event.clientY - rect.top;

  if (!state.result.notes.length) {
    el.tooltip.hidden = true;
    el.canvas.style.cursor = "default";
    return;
  }

  const { cellW, cellH, maxPitch } = getLayoutMetrics();
  const playheadPx = Math.max(1, state.playheadStep * cellW);

  if (state.isDraggingPlayhead || Math.abs(mx - playheadPx) <= 7) {
    el.canvas.style.cursor = "ew-resize";
    el.tooltip.hidden = true;
    return;
  }
  if (my <= RULER_HEIGHT) {
    el.canvas.style.cursor = "pointer";
    el.tooltip.hidden = true;
    return;
  }
  el.canvas.style.cursor = "default";

  if (mx < 0) {
    el.tooltip.hidden = true;
    return;
  }

  const step = Math.floor(mx / cellW);
  const row = Math.floor((my - RULER_HEIGHT) / cellH);
  const pitch = maxPitch - row;

  const hit = state.result.notes.find(
    (n) =>
      n.pitch === pitch &&
      step >= n.startStep &&
      step < n.startStep + n.durationSteps
  );

  if (!hit) {
    el.tooltip.hidden = true;
    return;
  }

  el.tooltip.textContent = `${midiNoteName(hit.pitch)} · Step ${hit.startStep + 1} · Len ${hit.durationSteps} · Ch ${hit.channel + 1} · Vol ${hit.velocity}`;
  el.tooltip.style.left = `${event.clientX + 12}px`;
  el.tooltip.style.top = `${event.clientY + 14}px`;
  el.tooltip.hidden = false;
}

function openSettings() {
  el.edgeMethod.value = state.config.edgeMethod;
  syncAllCustomSelects();
  el.settingsModal.hidden = false;
}

function closeSettings() {
  el.settingsModal.hidden = true;
}

function resetAllDefaults() {
  state.config = createDefaultConfig();
  state.waveform = WAVEFORM_PLUCK;
  state.loop = true;
  state.zoom = DEFAULT_ZOOM;
  audio.setWaveform(state.waveform);
  audio.setLoop(state.loop);
  audio.setBpm(state.config.bpm);
  syncControlsFromState();
  recompute();
}

function bindEvents() {
  const triggerPicker = () => el.fileInput.click();
  el.loadBtn.addEventListener("click", openLoadModal);
  el.emptyLoadBtn.addEventListener("click", openLoadModal);
  el.demoBtn.addEventListener("click", loadDemoArt);

  // Load Image modal
  el.loadCloseBtn.addEventListener("click", closeLoadModal);
  el.loadCancelBtn.addEventListener("click", closeLoadModal);
  el.loadBrowseBtn.addEventListener("click", triggerPicker);
  el.loadModal.addEventListener("click", (e) => {
    if (e.target === el.loadModal) closeLoadModal();
  });
  el.modalDropzone.addEventListener("click", triggerPicker);
  el.modalDropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      triggerPicker();
    }
  });
  ["dragenter", "dragover"].forEach((type) => {
    el.modalDropzone.addEventListener(type, (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.modalDropzone.classList.add("drag-over");
    });
  });
  ["dragleave", "drop"].forEach((type) => {
    el.modalDropzone.addEventListener(type, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (type === "drop" || !el.modalDropzone.contains(e.relatedTarget)) {
        el.modalDropzone.classList.remove("drag-over");
      }
    });
  });
  el.modalDropzone.addEventListener("drop", (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) loadImageFile(file);
  });

  el.pasteImageBtn.addEventListener("click", async () => {
    clearLoadError();
    if (!navigator.clipboard?.read) {
      showLoadError("Press Cmd+V (Mac) or Ctrl+V (Windows) to paste an image.");
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split("/")[1] || "png";
          const file = new File([blob], `pasted-image.${ext}`, { type: imgType });
          loadImageFile(file);
          return;
        }
      }
      showLoadError("No image found on your clipboard.");
    } catch {
      showLoadError("Clipboard access denied. Press Cmd+V / Ctrl+V instead.");
    }
  });

  // Global paste support for images
  window.addEventListener("paste", (e) => {
    if (document.activeElement?.tagName === "INPUT" && document.activeElement.type === "text") {
      return;
    }
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith("image/"));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        loadImageFile(file);
      }
    } else if (!el.loadModal.hidden) {
      showLoadError("Clipboard doesn't contain an image.");
    }
  });

  el.fileInput.addEventListener("change", () => {
    const file = el.fileInput.files?.[0];
    if (file) loadImageFile(file);
    el.fileInput.value = "";
  });

  el.startBtn.addEventListener("click", jumpToStart);
  el.playPauseBtn.addEventListener("click", togglePlayPause);
  el.endBtn.addEventListener("click", jumpToEnd);

  // Export modal
  el.exportBtn.addEventListener("click", openExportModal);
  el.exportCloseBtn.addEventListener("click", closeExportModal);
  el.exportCancelBtn.addEventListener("click", closeExportModal);
  el.exportModal.addEventListener("click", (e) => {
    if (e.target === el.exportModal) closeExportModal();
  });
  el.exportFormat.addEventListener("change", () => {
    el.exportError.hidden = true;
    updateExportHint();
  });
  el.exportConfirmBtn.addEventListener("click", async () => {
    if (!state.result.notes.length) return;
    const rawName = (el.exportFilename.value || "pixmel").trim().replace(/\.[^.]+$/, "");
    const baseName = rawName.replace(/[\\/:*?"<>|]+/g, "-") || "pixmel";
    const format = el.exportFormat.value || "mp3";

    el.exportError.hidden = true;
    if (format === "mid") {
      downloadMidi(state.result.notes, `${baseName}.mid`, state.config.bpm);
      closeExportModal();
      return;
    }

    el.exportConfirmBtn.disabled = true;
    el.exportConfirmBtn.textContent = format === "mp4" ? "Recording…" : "Exporting…";
    try {
      const videoMode = el.exportVideoImage.value || "logo";
      let videoImage = null;
      if (format === "mp4" && (videoMode === "logo" || videoMode === "original")) {
        videoImage =
          videoMode === "original" && state.image
            ? state.image
            : await loadStaticImage("./assets/logo.png");
      }
      await exportAudioFile({
        notes: state.result.notes,
        totalSteps: state.result.gridWidth,
        bpm: state.config.bpm,
        waveform: state.waveform,
        format,
        baseName,
        videoMode,
        videoImage,
        rollData: state.result,
      });
      closeExportModal();
    } catch (err) {
      el.exportError.textContent = err?.message || `Failed to export .${format} file.`;
      el.exportError.hidden = false;
      el.exportConfirmBtn.disabled = false;
      el.exportConfirmBtn.textContent = "Download";
    }
  });

  el.resetBtn.addEventListener("click", resetAllDefaults);

  // Sliders & toggles
  el.gridWidth.addEventListener("input", () => {
    state.config.gridWidth = Number(el.gridWidth.value);
    el.gridWidthVal.textContent = String(state.config.gridWidth);
    updateSliderFill(el.gridWidth);
    recompute();
  });
  el.gridHeight.addEventListener("input", () => {
    state.config.gridHeight = Number(el.gridHeight.value);
    el.gridHeightVal.textContent = String(state.config.gridHeight);
    updateSliderFill(el.gridHeight);
    recompute();
  });
  el.bpm.addEventListener("input", () => {
    state.config.bpm = Number(el.bpm.value);
    el.bpmVal.textContent = String(state.config.bpm);
    updateSliderFill(el.bpm);
    audio.setBpm(state.config.bpm);
  });
  el.threshold.addEventListener("input", () => {
    state.config.threshold = Number(el.threshold.value);
    el.thresholdVal.textContent = String(state.config.threshold);
    updateSliderFill(el.threshold);
    recompute();
  });
  el.cannyLow.addEventListener("input", () => {
    const low = Number(el.cannyLow.value);
    const high = Number(el.cannyHigh.value);
    state.config.cannyLow = low;
    if (low >= high) {
      state.config.cannyHigh = Math.min(255, low + 1);
      el.cannyHigh.value = String(state.config.cannyHigh);
      el.cannyHighVal.textContent = String(state.config.cannyHigh);
      updateSliderFill(el.cannyHigh);
    }
    el.cannyLowVal.textContent = String(low);
    updateSliderFill(el.cannyLow);
    recompute();
  });
  el.cannyHigh.addEventListener("input", () => {
    const high = Number(el.cannyHigh.value);
    const low = Number(el.cannyLow.value);
    state.config.cannyHigh = high;
    if (high <= low) {
      state.config.cannyLow = Math.max(0, high - 1);
      el.cannyLow.value = String(state.config.cannyLow);
      el.cannyLowVal.textContent = String(state.config.cannyLow);
      updateSliderFill(el.cannyLow);
    }
    el.cannyHighVal.textContent = String(high);
    updateSliderFill(el.cannyHigh);
    recompute();
  });
  el.edgeDetection.addEventListener("change", () => {
    state.config.edgeDetection = el.edgeDetection.checked;
    syncControlsFromState();
    recompute();
  });
  el.edgeKeepInterior.addEventListener("change", () => {
    state.config.edgeKeepInterior = el.edgeKeepInterior.checked;
    syncControlsFromState();
    recompute();
  });
  el.useVelocity.addEventListener("change", () => {
    state.config.useVelocity = el.useVelocity.checked;
    recompute();
  });
  el.mergeRuns.addEventListener("change", () => {
    state.config.mergeRuns = el.mergeRuns.checked;
    recompute();
  });
  el.colorQuantize.addEventListener("change", () => {
    state.config.colorQuantize = el.colorQuantize.checked;
    recompute();
  });
  el.scale.addEventListener("change", () => {
    state.config.scale = el.scale.value;
    recompute();
  });
  el.rootNote.addEventListener("change", () => {
    state.config.rootNote = Number(el.rootNote.value);
    recompute();
  });
  el.waveform.addEventListener("change", () => {
    state.waveform = el.waveform.value;
    audio.setWaveform(state.waveform);
  });
  el.zoomOutBtn.addEventListener("click", () => {
    setZoom(state.zoom - 2);
  });
  el.zoomInBtn.addEventListener("click", () => {
    setZoom(state.zoom + 2);
  });
  el.rollScroll.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 2 : -2;
        setZoom(state.zoom + delta, e.clientX, e.clientY);
      }
    },
    { passive: false }
  );
  el.loopPlayback.addEventListener("change", () => {
    state.loop = el.loopPlayback.checked;
    audio.setLoop(state.loop);
  });

  // Settings modal
  el.settingsBtn.addEventListener("click", openSettings);
  el.settingsCancelBtn.addEventListener("click", closeSettings);
  el.settingsModal.addEventListener("click", (e) => {
    if (e.target === el.settingsModal) closeSettings();
  });
  el.settingsApplyBtn.addEventListener("click", () => {
    state.config.edgeMethod = el.edgeMethod.value;
    syncControlsFromState();
    recompute();
    closeSettings();
  });
  el.settingsResetBtn.addEventListener("click", () => {
    resetAllDefaults();
    openSettings();
  });

  // Drag & drop
  ["dragenter", "dragover"].forEach((type) => {
    el.dropZone.addEventListener(type, (e) => {
      e.preventDefault();
      el.dropZone.classList.add("drag-over");
    });
  });
  ["dragleave", "drop"].forEach((type) => {
    el.dropZone.addEventListener(type, (e) => {
      e.preventDefault();
      if (type === "drop" || !el.dropZone.contains(e.relatedTarget)) {
        el.dropZone.classList.remove("drag-over");
      }
    });
  });
  el.dropZone.addEventListener("drop", (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) loadImageFile(file);
  });

  // Hover tooltip & playhead scrubbing
  const stepFromPointer = (clientX) => {
    const rect = el.canvas.getBoundingClientRect();
    const { cellW, gridWidth } = getLayoutMetrics();
    const raw = (clientX - rect.left) / cellW;
    return Math.max(0, Math.min(gridWidth - 1, Math.round(raw)));
  };

  el.canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !state.result.notes.length) return;
    const rect = el.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { cellW } = getLayoutMetrics();
    const playheadPx = Math.max(1, state.playheadStep * cellW);

    if (my <= RULER_HEIGHT || Math.abs(mx - playheadPx) <= 8) {
      e.preventDefault();
      state.isDraggingPlayhead = true;
      el.canvas.setPointerCapture(e.pointerId);
      const step = stepFromPointer(e.clientX);
      state.playheadStep = step;
      audio.seekTo(step);
      renderPianoRoll();
    }
  });

  el.canvas.addEventListener("pointermove", (e) => {
    if (state.isDraggingPlayhead) {
      const step = stepFromPointer(e.clientX);
      if (step !== state.playheadStep) {
        state.playheadStep = step;
        audio.seekTo(step);
        renderPianoRoll();
      }
      el.tooltip.hidden = true;
      return;
    }
    handleHover(e);
  });

  const endPlayheadDrag = (e) => {
    if (!state.isDraggingPlayhead) return;
    state.isDraggingPlayhead = false;
    try {
      el.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released.
    }
    el.canvas.style.cursor = "default";
  };
  el.canvas.addEventListener("pointerup", endPlayheadDrag);
  el.canvas.addEventListener("pointercancel", endPlayheadDrag);

  el.canvas.addEventListener("mouseleave", () => {
    el.tooltip.hidden = true;
    if (!state.isDraggingPlayhead) {
      el.canvas.style.cursor = "default";
    }
  });

  // Close custom dropdowns on outside click
  document.addEventListener("click", closeAllCustomSelects);

  // Keyboard shortcuts (Space always toggles Play/Pause even when a sidebar control is focused)
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.code === "Escape") {
        closeAllCustomSelects();
        if (!el.loadModal.hidden) closeLoadModal();
        if (!el.exportModal.hidden) closeExportModal();
        if (!el.settingsModal.hidden) closeSettings();
        return;
      }
      if (
        e.code === "Space" &&
        !anyModalOpen() &&
        state.result.notes.length > 0
      ) {
        e.preventDefault();
        togglePlayPause();
      }
    },
    true
  );
}

populateSelects();
syncControlsFromState();
syncTransportButtons();
bindEvents();
renderPianoRoll();
