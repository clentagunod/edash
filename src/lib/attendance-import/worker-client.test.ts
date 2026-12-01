import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sf2Reader } from './worker-client';

/** Stands in for the browser Worker so a crash can be triggered on demand. */
class FakeWorker {
  static latest: FakeWorker;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Partial<ErrorEvent>) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { FakeWorker.latest = this; }
}

beforeEach(() => { vi.stubGlobal('Worker', FakeWorker); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Sf2Reader', () => {
  it('shows a short message for a worker crash and logs its cause to the console', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reader = new Sf2Reader();
    const result = reader.parse(new ArrayBuffer(4));
    FakeWorker.latest.onerror!({ message: 'Uncaught ReferenceError: window is not defined', filename: 'worker.ts', lineno: 3, colno: 7 });
    await expect(result).rejects.toThrow('The SF2 reader failed. Choose the file again.');
    expect(log).toHaveBeenCalledWith('SF2 reader worker crashed: Uncaught ReferenceError: window is not defined (worker.ts:3:7)');
    expect(FakeWorker.latest.terminate).toHaveBeenCalled();
  });

  it('fails immediately when the worker reply cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reader = new Sf2Reader();
    const result = reader.parse(new ArrayBuffer(4));
    FakeWorker.latest.onmessageerror!(new MessageEvent('messageerror'));
    await expect(result).rejects.toThrow('could not return its results');
    expect(FakeWorker.latest.terminate).toHaveBeenCalled();
  });
});
