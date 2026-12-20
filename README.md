<div align="center">

<img src="./assets/logo.png" alt="Pixmel logo" width="84" />

# Pixmel Web

**Turn any image into playable Piano Roll pixel art, right in your browser.**

[![Zero Backend](https://img.shields.io/badge/backend-none-3b82f6?style=flat-square)](#architecture)
[![Audio](https://img.shields.io/badge/audio-Web%20Audio%20API-22c55e?style=flat-square)](#features)
[![Exports](https://img.shields.io/badge/export-MP3%20%7C%20MP4%20%7C%20MID%20%7C%20OGG%20%7C%20WAV-ffb84d?style=flat-square)](#export-formats)
[![Desktop App](https://img.shields.io/badge/desktop-Python%20Edition-68a0d4?style=flat-square)](https://github.com/NN-Coder/pixmel)

</div>

---

## Overview

**Pixmel Web** transforms `PNG`, `JPG`, `WEBP`, and `GIF` images into playable multi-channel Piano Roll melodies with real-time polyphonic synthesis and instant media exports. Everything runs **100% client-side** in the browser — images never leave your device.

## Demo

Below is an example input image converted with Pixmel's **default settings** plus **Remove Background** and **Fill Shape** enabled (`64 × 48` grid, `140 BPM`, `Chromatic`, `Pluck/Bell`).

| Example Image | Resulting Melody (`.mp4`) |
| :---: | :---: |
| <img src="./assets/demo-image.png" alt="Example faceted diamond image on a white background" width="320" /> | <video src="https://github.com/NN-Coder/pixmel-web/raw/main/assets/demo.mp4" controls width="420"></video><br /><sub>If your viewer doesn't play inline video, <a href="./assets/demo.mp4">open <code>assets/demo.mp4</code></a>.</sub> |

## Features

### Image-to-Piano Roll Pipeline
- **Flexible Input:** Load images via drag-and-drop, file browser, or direct clipboard paste (`Cmd+V` / `Ctrl+V`).
- **Grid & Tempo Controls:** Adjust pattern length (`16–128` 16th-note steps), pitch height (`12–72` rows), and tempo (`40–240 BPM`) with live updates.
- **Brightness → Volume:** Optionally map pixel luminance to MIDI note velocity for dynamic expression.
- **Connect Notes:** Merge contiguous same-pitch, same-channel pixels into sustained notes.
- **Color Channels:** Perceptual redmean mapping onto the **FL Studio 16-color Piano Roll palette** (MIDI channels `1–16`).

### Cleanup & Background Removal
- **Remove Background:** Switch between the default single-slider **Sobel** detector and the two-slider **Canny** detector (pure-JS Gaussian blur, non-maximum suppression, and hysteresis) in **Settings**.
- **Fill Shape:** Seals small gaps in detected outlines and flood-fills the interior while keeping opaque or white backgrounds completely clear.

### Interactive Piano Roll & Live Audio
- **Polyphonic Synth:** Built-in **Pluck/Bell**, **Sine**, and **Triangle** waveforms with click-free envelopes, dynamic polyphony gain scaling, and `tanh` soft clipping via `WaveShaperNode`.
- **Sample-Accurate Transport:** Floating **Jump to start**, **Play / Pause**, and **Jump to end** pill synced to `AudioContext.currentTime`, with a draggable playhead and clickable bar ruler.
- **Responsive Viewport:** Sticky piano key column, hover note tooltips, magnifying glass zoom controls, and trackpad pinch-to-zoom anchored on your cursor.
- **Scale Quantization:** Snap every row to `Chromatic`, `Major`, `Minor`, `Minor Pentatonic`, or `Major Pentatonic` across any root note (`C`–`B`).

## Export Formats

Click the **Export** (download) icon to open the export dialog, name your file, and pick a format:

| Format | Description | Notes |
| :--- | :--- | :--- |
| **MP3 Audio (`.mp3`)** *(default)* | Compressed audio rendered from your active sound & tempo | Uses `lamejs` when online |
| **MP4 Video (`.mp4`)** | `1280×720` video with your melody | Choose **Pixmel Logo**, **Original Image**, **Pixel Art (Static)**, or **Pixel Art + Playhead (Animated)**; requires browser `video/mp4` `MediaRecorder` support |
| **MIDI File (`.mid`)** | Standard Format 0 multi-channel MIDI | Preserves FL Studio channels `1–16` |
| **OGG Audio (`.ogg`)** | Compact OGG/Opus audio | Requires browser `audio/ogg` `MediaRecorder` support |
| **WAV Audio (`.wav`)** | Lossless 16-bit PCM audio at `44.1 kHz` | 100% offline, zero dependencies |

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / Pause (even while a sidebar control is focused) |
| `Cmd+V` / `Ctrl+V` | Paste an image from your clipboard |
| `Pinch` / `Ctrl+Scroll` | Zoom Piano Roll around your cursor |
| `Esc` | Close open menus or modals |

## Using Exported `.mid` Files in FL Studio

1. Export your pattern as **MIDI File (`.mid`)**.
2. Drag the file into a Channel Rack instrument or open the Piano Roll and select **File → Import → MIDI file…**.
3. Keep color/channel mapping enabled so the 16 note colors stay assigned to MIDI channels `1–16`.

## Architecture

```text
pixmel-web/
├── index.html           # App shell, toolbar, sidebar, Piano Roll & modals
├── styles.css           # Dark-slate theme, custom controls & frosted modals
├── assets/
│   ├── logo.png         # Pixmel logo (128×128)
│   ├── favicon.png      # Browser favicon (64×64)
│   ├── demo-image.png   # README example input image
│   └── demo.mp4         # README example melody video
└── src/
    ├── app.js           # UI state, custom dropdowns, Piano Roll & scrubbing
    ├── imageToMidi.js   # Resampling, Sobel/Canny edges, fill-shape & scaling
    ├── audioEngine.js   # Real-time Web Audio lookahead polyphonic synth
    ├── audioExport.js   # Offline rendering & MP3/MP4/OGG/WAV encoders
    └── midiExport.js    # Pure-JS Standard MIDI File (Type 0) encoder
```

## Related

- Looking for the native desktop edition? Check out **[pixmel](https://github.com/NN-Coder/pixmel)** (Python + `customtkinter` + `sounddevice`).

---

<div align="center">
  Built by <a href="https://github.com/NN-Coder">NN-Coder</a> · © 2026 Pixmel
</div>
