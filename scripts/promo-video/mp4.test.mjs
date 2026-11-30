// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { muxMp4, readMovieInfo, topLevelBoxes } from './mp4.mjs';

const fakeSample = (bytes, key = false) => ({ data: Uint8Array.from(bytes), key });
const avcC = Uint8Array.from([1, 0x4d, 0, 0x28, 0xff, 0xe1, 0, 0]);

describe('muxMp4', () => {
  const samples = [fakeSample([0, 0, 0, 1, 0x65], true), fakeSample([0, 0, 0, 1, 0x41]), fakeSample([0, 0, 0, 2, 0x41, 9])];
  const file = muxMp4({ width: 1280, height: 720, fps: 30, avcC, samples });

  it('writes a fast-start layout: ftyp, then moov, then mdat', () => {
    expect(topLevelBoxes(file).map((b) => b.type)).toEqual(['ftyp', 'moov', 'mdat']);
  });

  it('points the chunk offset at the first sample inside mdat', () => {
    const mdat = topLevelBoxes(file).find((b) => b.type === 'mdat');
    const view = new DataView(file.buffer);
    const stco = file.findIndex((_, i) => String.fromCharCode(...file.subarray(i + 4, i + 8)) === 'stco');
    expect(view.getUint32(stco + 16)).toBe(mdat.offset + 8);
    expect([...file.subarray(mdat.offset + 8, mdat.offset + 13)]).toEqual([0, 0, 0, 1, 0x65]);
    expect(mdat.size).toBe(8 + 5 + 5 + 6);
  });

  it('records duration, size, sample count and codec', () => {
    expect(readMovieInfo(file)).toEqual({ durationSeconds: 0.1, sampleCount: 3, width: 1280, height: 720, codec: 'avc1' });
  });

  it('rejects input that would make an unplayable file', () => {
    expect(() => muxMp4({ width: 2, height: 2, fps: 30, avcC, samples: [] })).toThrow(/no samples/);
    expect(() => muxMp4({ width: 2, height: 2, fps: 30, avcC, samples: [fakeSample([1])] })).toThrow(/key frame/);
    expect(() => muxMp4({ width: 2, height: 2, fps: 30, avcC: new Uint8Array(), samples })).toThrow(/avcC/);
  });
});

// The landing-page video is lazy-loaded on desktop; keep it short and light.
describe('public/assets/edash/video.mp4', async () => {
  const video = new Uint8Array(await readFile(new URL('../../public/assets/edash/video.mp4', import.meta.url)));

  it('is a fast-start 16:9 H.264 MP4', () => {
    const types = topLevelBoxes(video).map((b) => b.type);
    expect(types.indexOf('moov')).toBeGreaterThan(-1);
    expect(types.indexOf('moov')).toBeLessThan(types.indexOf('mdat'));
    const info = readMovieInfo(video);
    expect(info.codec).toBe('avc1');
    expect(info.width / info.height).toBeCloseTo(16 / 9, 2);
  });

  it('runs no longer than 50 seconds and stays within 2.5 MB', () => {
    expect(readMovieInfo(video).durationSeconds).toBeLessThanOrEqual(50);
    expect(video.length).toBeLessThanOrEqual(2.5 * 1024 * 1024);
  });
});
