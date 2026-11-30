#!/usr/bin/env node
// Renders scripts/promo-video/storyboard.htm into public/assets/edash/video.mp4.
//
//   node scripts/promo-video/render.mjs                    # full render
//   node scripts/promo-video/render.mjs --preview 2 6.5 12 # PNG stills only
//   node scripts/promo-video/render.mjs --help
//
// Each frame is drawn deterministically (window.seek(t)), screenshotted by
// headless Chrome, and encoded to H.264 with the browser's WebCodecs
// VideoEncoder. mp4.mjs then writes a fast-start MP4. No ffmpeg or npm
// packages needed; only a local Chrome or Edge (override with CHROME_PATH).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { muxMp4, readMovieInfo } from './mp4.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const MAX_SECONDS = 50;

const HELP = `Usage: node scripts/promo-video/render.mjs [options]
  --output <file>     MP4 path (default public/assets/edash/video.mp4)
  --fps <n>           Frame rate (default 30)
  --bitrate <bps>     Target H.264 bitrate (default 320000)
  --preview <t...>    Save PNG stills at these times (seconds) instead of encoding
  --preview-dir <dir> Where stills go (default .vite/promo-video-preview)
  --help              Show this help
Environment: CHROME_PATH overrides the browser executable.`;

function parseArgs(argv) {
  const opts = { output: path.join(root, 'public/assets/edash/video.mp4'), fps: 30, bitrate: 320_000, preview: null, previewDir: path.join(root, '.vite/promo-video-preview') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { console.log(HELP); process.exit(0); }
    else if (a === '--output') opts.output = path.resolve(argv[++i]);
    else if (a === '--fps') opts.fps = Number(argv[++i]);
    else if (a === '--bitrate') opts.bitrate = Number(argv[++i]);
    else if (a === '--preview-dir') opts.previewDir = path.resolve(argv[++i]);
    else if (a === '--preview') { opts.preview = []; while (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.preview.push(Number(argv[++i])); }
    else throw new Error(`Unknown option ${a}\n\n${HELP}`);
  }
  if (!Number.isInteger(opts.fps) || opts.fps < 1 || opts.fps > 60) throw new Error('--fps must be an integer 1-60');
  if (!(opts.bitrate >= 50_000)) throw new Error('--bitrate must be at least 50000');
  if (opts.preview && (!opts.preview.length || opts.preview.some((t) => !Number.isFinite(t)))) throw new Error('--preview needs one or more times in seconds');
  return opts;
}

function findChrome() {
  const candidates = [process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error('No Chrome/Edge found. Set CHROME_PATH.');
  return found;
}

// Serves only the storyboard folder and the E-Dash brand assets.
const SERVED = ['/scripts/promo-video/', '/public/assets/edash/'];
const TYPES = { '.htm': 'text/html; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
async function startServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + pathname);
    const allowed = SERVED.some((prefix) => pathname.startsWith(prefix)) && file.startsWith(root + path.sep) && existsSync(file) && TYPES[path.extname(file)];
    if (!allowed) { res.statusCode = 404; res.end('not found'); return; }
    res.setHeader('Content-Type', TYPES[path.extname(file)]);
    res.end(readFileSync(file));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

async function launchChrome(profileDir) {
  const chrome = spawn(findChrome(), ['--headless=new', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-device-scale-factor=1', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const debugUrl = await new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error('Browser startup timed out')), 20_000);
    chrome.stderr.on('data', (chunk) => { text += chunk; const m = text.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); resolve(m[1]); } });
    chrome.on('error', reject);
  });
  const endpoint = new URL(debugUrl);
  const targets = await (await fetch(`http://${endpoint.host}/json`)).json();
  const socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  let seq = 0; const waiting = new Map(); const errors = [];
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) { const p = waiting.get(msg.id); if (p) { waiting.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); } }
    else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  return { send, evaluate, errors, close: () => { try { socket.close(); } catch { /* already closed */ } chrome.kill(); } };
}

// Runs inside the page. Collects encoded chunks for Node to pull back.
const ENCODER_SETUP = (cfg) => `(async () => {
  const cfg = ${JSON.stringify(cfg)};
  const support = await VideoEncoder.isConfigSupported(cfg);
  if (!support.supported) throw new Error('H.264 config not supported: ' + JSON.stringify(cfg));
  window.__chunks = []; window.__encError = null; window.__avcC = null;
  window.__encoder = new VideoEncoder({
    output(chunk, meta) {
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
      window.__chunks.push({ key: chunk.type === 'key', ts: chunk.timestamp, data });
      const d = meta && meta.decoderConfig && meta.decoderConfig.description;
      if (d && !window.__avcC) window.__avcC = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)) : new Uint8Array(d.slice(0));
    },
    error(e) { window.__encError = String(e); },
  });
  window.__encoder.configure(cfg);
  window.__encodeFrame = async (b64, index, fps, keyEvery) => {
    if (window.__encError) throw new Error(window.__encError);
    const blob = await (await fetch('data:image/jpeg;base64,' + b64)).blob();
    const bitmap = await createImageBitmap(blob);
    const frame = new VideoFrame(bitmap, { timestamp: Math.round(index * 1e6 / fps), duration: Math.round(1e6 / fps) });
    window.__encoder.encode(frame, { keyFrame: index % keyEvery === 0 });
    frame.close(); bitmap.close();
    while (window.__encoder.encodeQueueSize > 6) await new Promise((r) => window.__encoder.addEventListener('dequeue', r, { once: true }));
  };
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  window.__drain = (from, count) => window.__chunks.slice(from, from + count).map((c) => ({ key: c.key, ts: c.ts, data: b64(c.data) }));
  window.__avcCBase64 = () => b64(window.__avcC);
  return true;
})()`;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const server = await startServer();
  const profileDir = mkdtempSync(path.join(tmpdir(), 'edash-promo-chrome-'));
  const browser = await launchChrome(profileDir);
  const { send, evaluate } = browser;
  try {
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/scripts/promo-video/storyboard.htm` });
    await evaluate(`new Promise((r, j) => { const t0 = Date.now(); const w = () => window.ready ? r() : Date.now() - t0 > 15000 ? j(new Error('storyboard did not load')) : setTimeout(w, 50); w(); })`);
    const total = await evaluate('window.ready');
    if (browser.errors.length) throw new Error('Storyboard errors:\n' + browser.errors.join('\n'));
    const scenes = await evaluate('window.SCENES');
    console.log(`Storyboard: ${total.toFixed(2)} s, ${scenes.length} scenes`);
    if (total > MAX_SECONDS) throw new Error(`Storyboard is ${total}s; the limit is ${MAX_SECONDS}s`);
    // PNG for previews; JPEG q95 for encoding (much faster, and invisible after H.264).
    const shot = async (format = 'png') => (await send('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality: 95 } : {}), optimizeForSpeed: format === 'jpeg', clip: { x: 0, y: 0, width: 1280, height: 720, scale: 1 } })).data;

    if (opts.preview) {
      mkdirSync(opts.previewDir, { recursive: true });
      for (const t of opts.preview) {
        await evaluate(`window.seek(${t})`);
        const file = path.join(opts.previewDir, `frame-${t.toFixed(2).padStart(6, '0')}.png`);
        writeFileSync(file, Buffer.from(await shot(), 'base64'));
        console.log(file);
      }
      return;
    }

    const frames = Math.round(total * opts.fps);
    const keyEvery = opts.fps * 4; // key frame every 4 s: keeps size down, still seeks fine
    await evaluate(ENCODER_SETUP({ codec: 'avc1.4d0028', width: 1280, height: 720, bitrate: opts.bitrate, framerate: opts.fps, latencyMode: 'quality', avc: { format: 'avc' } }));
    const started = Date.now();
    for (let i = 0; i < frames; i++) {
      await evaluate(`window.seek(${i / opts.fps})`);
      const jpeg = await shot('jpeg');
      await evaluate(`window.__encodeFrame(${JSON.stringify(jpeg)}, ${i}, ${opts.fps}, ${keyEvery})`);
      if (i % opts.fps === 0) process.stdout.write(`\rEncoding ${i}/${frames} frames`);
    }
    await evaluate('window.__encoder.flush()');
    const encError = await evaluate('window.__encError');
    if (encError) throw new Error(encError);
    process.stdout.write(`\rEncoded ${frames} frames in ${((Date.now() - started) / 1000).toFixed(0)} s\n`);
    if (browser.errors.length) throw new Error('Page errors:\n' + browser.errors.join('\n'));

    const count = await evaluate('window.__chunks.length');
    if (count !== frames) throw new Error(`Encoder returned ${count} chunks for ${frames} frames`);
    const samples = [];
    for (let from = 0; from < count; from += 150) {
      for (const c of await evaluate(`window.__drain(${from}, 150)`)) samples.push({ key: c.key, ts: c.ts, data: Buffer.from(c.data, 'base64') });
    }
    samples.forEach((s, i) => { if (i && s.ts <= samples[i - 1].ts) throw new Error('Out-of-order timestamps (B-frames?) are not supported'); });
    const avcC = Buffer.from(await evaluate('window.__avcCBase64()'), 'base64');
    const mp4 = muxMp4({ width: 1280, height: 720, fps: opts.fps, avcC, samples });
    mkdirSync(path.dirname(opts.output), { recursive: true });
    writeFileSync(opts.output, mp4);
    const info = readMovieInfo(mp4);
    console.log(`Wrote ${path.relative(root, opts.output)}: ${(mp4.length / 1024).toFixed(0)} KB, ${info.durationSeconds.toFixed(2)} s, ${info.width}x${info.height}, ${samples.filter((s) => s.key).length} key frames`);
  } finally {
    browser.close();
    server.close();
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Chrome may still hold files briefly */ }
  }
}

main().catch((error) => { console.error(error.message || error); process.exitCode = 1; });
