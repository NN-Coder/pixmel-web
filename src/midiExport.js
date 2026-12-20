/**
 * Pure-JS Standard MIDI File (Format 0) encoder for Pixmel Web.
 * Exports FL Studio-compatible multi-channel .mid files (channels 0-15 -> FL 1-16).
 */

/** Encode a non-negative integer as a MIDI variable-length quantity (VLQ). */
function writeVlq(value, out) {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.push((v & 0x7f) | 0x80);
    v >>= 7;
  }
  for (let i = bytes.length - 1; i >= 0; i--) {
    out.push(bytes[i]);
  }
}

function writeUint16(value, out) {
  out.push((value >> 8) & 0xff, value & 0xff);
}

function writeUint32(value, out) {
  out.push(
    (value >> 24) & 0xff,
    (value >> 16) & 0xff,
    (value >> 8) & 0xff,
    value & 0xff
  );
}

function writeAscii(str, out) {
  for (let i = 0; i < str.length; i++) {
    out.push(str.charCodeAt(i) & 0x7f);
  }
}

/** Build a Uint8Array containing a Standard MIDI File (Type 0). */
export function buildMidiBytes(notes, bpm = 140, ticksPerBeat = 480, trackName = "Pixmel") {
  const track = [];

  // Track name meta event (FF 03 len text)
  writeVlq(0, track);
  track.push(0xff, 0x03);
  writeVlq(trackName.length, track);
  writeAscii(trackName, track);

  // Set tempo meta event (FF 51 03 tt tt tt)
  const tempoUs = Math.max(1, Math.round(60_000_000 / Math.max(1, bpm)));
  writeVlq(0, track);
  track.push(0xff, 0x51, 0x03, (tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff);

  const ticksPerStep = Math.floor(ticksPerBeat / 4); // 16th-note grid

  // Sort order: note_off (0) before note_on (1) at identical ticks
  const events = [];
  for (const note of notes) {
    const startTick = Math.max(0, Math.round(note.startStep)) * ticksPerStep;
    const endTick = startTick + Math.max(1, Math.round(note.durationSteps)) * ticksPerStep;
    const ch = Math.max(0, Math.min(15, Math.round(note.channel)));
    const pitch = Math.max(0, Math.min(127, Math.round(note.pitch)));
    const vel = Math.max(1, Math.min(127, Math.round(note.velocity)));

    events.push({ tick: startTick, order: 1, status: 0x90 | ch, pitch, vel, ch });
    events.push({ tick: endTick, order: 0, status: 0x80 | ch, pitch, vel: 0, ch });
  }

  events.sort(
    (a, b) =>
      a.tick - b.tick || a.order - b.order || a.ch - b.ch || a.pitch - b.pitch
  );

  let lastTick = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - lastTick);
    writeVlq(delta, track);
    track.push(ev.status, ev.pitch, ev.vel);
    lastTick = ev.tick;
  }

  // End of track meta event (FF 2F 00)
  writeVlq(0, track);
  track.push(0xff, 0x2f, 0x00);

  // Header chunk: MThd, length=6, format=0, ntrks=1, division=ticksPerBeat
  const bytes = [];
  writeAscii("MThd", bytes);
  writeUint32(6, bytes);
  writeUint16(0, bytes);
  writeUint16(1, bytes);
  writeUint16(ticksPerBeat, bytes);

  // Track chunk: MTrk, length, data
  writeAscii("MTrk", bytes);
  writeUint32(track.length, bytes);
  for (let i = 0; i < track.length; i++) {
    bytes.push(track[i]);
  }

  return new Uint8Array(bytes);
}

/** Trigger a browser download of the generated .mid file. */
export function downloadMidi(notes, filename = "pixmel.mid", bpm = 140) {
  const bytes = buildMidiBytes(notes, bpm);
  const blob = new Blob([bytes], { type: "audio/midi" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".mid") ? filename : `${filename}.mid`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
