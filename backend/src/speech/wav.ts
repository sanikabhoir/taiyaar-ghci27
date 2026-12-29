/** Minimal PCM WAV helpers (16-bit mono). */

export function makeWav(samples: Int16Array, sampleRate: number): Buffer {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

export interface WavInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  data: Buffer;
}

/** Parse a PCM WAV, walking chunks (Sarvam may add LIST chunks). */
export function parseWav(buf: Buffer): WavInfo {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a WAV file");
  let off = 12;
  let fmt: Omit<WavInfo, "data"> | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === "fmt ") fmt = { channels: buf.readUInt16LE(body + 2), sampleRate: buf.readUInt32LE(body + 4), bitsPerSample: buf.readUInt16LE(body + 14) };
    if (id === "data") {
      if (!fmt) throw new Error("WAV data before fmt");
      return { ...fmt, data: buf.subarray(body, Math.min(buf.length, body + size)) };
    }
    off = body + size + (size % 2);
  }
  throw new Error("WAV has no data chunk");
}

export function wavDurationSeconds(buf: Buffer): number {
  const w = parseWav(buf);
  return w.data.length / (w.sampleRate * w.channels * (w.bitsPerSample / 8));
}

/** Concatenate WAVs with identical format (used to join TTS chunks). */
export function concatWavs(parts: Buffer[]): Buffer {
  if (parts.length === 1) return parts[0];
  const parsed = parts.map(parseWav);
  const f = parsed[0];
  if (parsed.some((p) => p.sampleRate !== f.sampleRate || p.channels !== 1 || p.bitsPerSample !== 16)) {
    throw new Error("cannot join WAVs with different formats");
  }
  const data = Buffer.concat(parsed.map((p) => p.data));
  return makeWav(new Int16Array(data.buffer, data.byteOffset, data.length / 2), f.sampleRate);
}

/** Split text into chunks of at most `max` characters, preferring sentence boundaries. */
export function chunkText(text: string, max: number): string[] {
  const sentences = text.match(/[^.!?।]+[.!?।]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      out.push(cur.trim());
      cur = "";
    }
    if (s.length > max) {
      for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max).trim());
    } else cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}
