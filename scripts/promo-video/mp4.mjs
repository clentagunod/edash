// Minimal fast-start MP4 writer for one H.264 video track (no audio, no B-frames).
// Layout: ftyp, moov, mdat, so browsers can start playing before the file finishes
// downloading. Input samples come straight from WebCodecs VideoEncoder with
// avc.format = 'avc' (length-prefixed NAL units); `avcC` is the encoder's
// decoderConfig.description.

const u8 = (...bytes) => Uint8Array.from(bytes);
const u16 = (v) => u8((v >>> 8) & 255, v & 255);
const u32 = (v) => u8((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const zeros = (n) => new Uint8Array(n);

function concat(parts) {
  const flat = parts.flat(Infinity);
  const out = new Uint8Array(flat.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of flat) { out.set(p, offset); offset += p.length; }
  return out;
}

function box(type, ...payload) {
  const body = concat(payload);
  return concat([u32(body.length + 8), ascii(type), body]);
}
const fullBox = (type, version, flags, ...payload) => box(type, u8(version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255), ...payload);

const MATRIX = [u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)];

/**
 * @param {{ width: number, height: number, fps: number, avcC: Uint8Array,
 *   samples: { data: Uint8Array, key: boolean }[] }} input
 * @returns {Uint8Array} complete MP4 file
 */
export function muxMp4({ width, height, fps, avcC, samples }) {
  if (!samples.length) throw new Error('muxMp4: no samples');
  if (!samples[0].key) throw new Error('muxMp4: first sample must be a key frame');
  if (!avcC?.length) throw new Error('muxMp4: missing avcC decoder configuration');
  const timescale = fps * 1000;
  const delta = 1000;
  const mediaDuration = samples.length * delta;
  const movieDuration = Math.round((samples.length / fps) * 1000); // mvhd/tkhd in ms

  const build = (mdatOffset) => {
    const avc1 = box('avc1',
      zeros(6), u16(1), // reserved, data_reference_index
      zeros(16), u16(width), u16(height),
      u32(0x00480000), u32(0x00480000), u32(0), u16(1),
      zeros(32), u16(0x0018), u16(0xffff),
      box('avcC', avcC));
    const keyIndexes = samples.flatMap((s, i) => (s.key ? [u32(i + 1)] : []));
    const stbl = box('stbl',
      fullBox('stsd', 0, 0, u32(1), avc1),
      fullBox('stts', 0, 0, u32(1), u32(samples.length), u32(delta)),
      fullBox('stss', 0, 0, u32(keyIndexes.length), keyIndexes),
      fullBox('stsc', 0, 0, u32(1), u32(1), u32(samples.length), u32(1)),
      fullBox('stsz', 0, 0, u32(0), u32(samples.length), samples.map((s) => u32(s.data.length))),
      fullBox('stco', 0, 0, u32(1), u32(mdatOffset)));
    const minf = box('minf',
      fullBox('vmhd', 0, 1, zeros(8)),
      box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
      stbl);
    const mdia = box('mdia',
      fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(mediaDuration), u16(0x55c4), u16(0)),
      fullBox('hdlr', 0, 0, u32(0), ascii('vide'), zeros(12), ascii('VideoHandler\0')),
      minf);
    const tkhd = fullBox('tkhd', 0, 3,
      u32(0), u32(0), u32(1), u32(0), u32(movieDuration),
      zeros(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width << 16), u32(height << 16));
    const mvhd = fullBox('mvhd', 0, 0,
      u32(0), u32(0), u32(1000), u32(movieDuration),
      u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(2));
    return box('moov', mvhd, box('trak', tkhd, mdia));
  };

  const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'));
  // moov's size does not depend on the offset value, so measure once and rebuild.
  const moovSize = build(0).length;
  const mdatPayload = concat(samples.map((s) => s.data));
  const moov = build(ftyp.length + moovSize + 8);
  return concat([ftyp, moov, u32(mdatPayload.length + 8), ascii('mdat'), mdatPayload]);
}

/** Top-level box list: [{ type, offset, size }]. Used by tests and the probe. */
export function topLevelBoxes(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxes = [];
  for (let offset = 0; offset + 8 <= bytes.length;) {
    const size = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (size < 8) throw new Error(`Bad box size ${size} at ${offset}`);
    boxes.push({ type, offset, size });
    offset += size;
  }
  return boxes;
}

/** Reads timescale/duration from mvhd and the sample count from stsz. */
export function readMovieInfo(bytes) {
  const find = (type, from = 0) => {
    for (let i = from; i + 8 <= bytes.length; i++) {
      if (bytes[i + 4] === type.charCodeAt(0) && bytes[i + 5] === type.charCodeAt(1)
        && bytes[i + 6] === type.charCodeAt(2) && bytes[i + 7] === type.charCodeAt(3)) return i;
    }
    return -1;
  };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mvhd = find('mvhd');
  const stsz = find('stsz');
  const tkhd = find('tkhd');
  if (mvhd < 0 || stsz < 0 || tkhd < 0) throw new Error('Not an MP4 with a video track');
  const timescale = view.getUint32(mvhd + 20);
  const duration = view.getUint32(mvhd + 24);
  return {
    durationSeconds: duration / timescale,
    sampleCount: view.getUint32(stsz + 16),
    width: view.getUint32(tkhd + 84) >>> 16,
    height: view.getUint32(tkhd + 88) >>> 16,
    // 'avc1' is also an ftyp brand, so look for the avcC config box instead.
    codec: find('avcC') >= 0 ? 'avc1' : 'unknown',
  };
}
