// Recorder: cursor overlay, human typing, smooth scroll, logged waits. Frames come from Playwright's screencast with timestamps.
import { chromium } from '@playwright/test';
import fs from 'node:fs'; import path from 'node:path';
export const DIR = path.resolve(import.meta.dirname, '..');
export const CFG = JSON.parse(fs.readFileSync(path.join(DIR, 'config/scenes.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OVERLAY = (zoom) => {
  if (window.__cur) return;
  const z = document.createElement('style');
  z.textContent = `html{zoom:${zoom};scrollbar-width:none}::-webkit-scrollbar{display:none}
   #__c{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;zoom:${1 / zoom};width:44px;height:44px;will-change:transform;filter:drop-shadow(0 3px 5px #0007)}
   .__r{position:fixed;z-index:2147483646;pointer-events:none;zoom:${1 / zoom};width:76px;height:76px;margin:-38px 0 0 -38px;border-radius:50%;background:#F2A93B99;border:4px solid #F2A93B;animation:__r .6s ease-out forwards}
   @keyframes __r{from{transform:scale(.2);opacity:1}to{transform:scale(1.25);opacity:0}}`;
  document.head.append(z);
  const c = document.createElement('div'); c.id = '__c';
  c.innerHTML = '<svg viewBox="0 0 24 24" width="44" height="44"><path d="M4 2l15 11.2-6.6.9 3.8 7-2.9 1.5-3.7-7.1L4 20z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.documentElement.append(c);
  let x = 0, y = 0; const put = () => (c.style.transform = `translate(${x - 7}px,${y - 4}px)`);
  const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const run = (ms, f) => new Promise((ok) => { const t0 = performance.now(); (function s(t) { const k = Math.min(1, Math.max(0, (t - t0) / ms)); f(ease(k)); k < 1 ? requestAnimationFrame(s) : ok(); })(t0); });
  window.__cur = {
    set: (a, b) => { x = a; y = b; put(); },
    to: (a, b, ms) => { const x0 = x, y0 = y; return run(ms, (k) => { x = x0 + (a - x0) * k; y = y0 + (b - y0) * k; put(); }); },
    ripple: () => { const r = document.createElement('div'); r.className = '__r'; r.style.left = x + 'px'; r.style.top = y + 'px'; document.documentElement.append(r); setTimeout(() => r.remove(), 700); },
    scroll: (dy, ms) => { const e = document.scrollingElement, s0 = e.scrollTop; return run(ms, (k) => window.scrollTo({ top: s0 + dy * k, behavior: 'instant' })); },
  };
};

export class Scene {
  constructor(id, page, zoom) { Object.assign(this, { id, page, zoom, cuts: [], pos: [1500, 900], frames: [], log: [] }); }
  async overlay() { await this.page.evaluate(OVERLAY, this.zoom); await this.page.evaluate(([x, y]) => window.__cur.set(x, y), this.pos); }
  async start() {
    this.dir = path.join(DIR, '.work/frames', this.id); fs.rmSync(this.dir, { recursive: true, force: true }); fs.mkdirSync(this.dir, { recursive: true });
    await this.page.screencast.start({ size: { width: 1920, height: 1080 }, quality: 95, fps: 30, onFrame: (f) => { const n = `${String(this.frames.length).padStart(5, '0')}.jpg`; this.frames.push({ t: f.timestamp, n }); fs.writeFileSync(path.join(this.dir, n), f.data); } });
    await sleep(250); this.t0 = Date.now();
  }
  /** Seconds of finished video so far (cut waits removed). */
  get now() { return (Date.now() - this.t0 - this.cuts.reduce((a, [s, e]) => a + e - s, 0)) / 1000; }
  mark(label) { this.log.push({ at: +this.now.toFixed(2), label }); }
  hold(ms) { return sleep(ms); }
  async until(sec) { const d = sec - this.now; if (d > 0) await sleep(d * 1000); }
  /** Wait for `cond`; anything beyond `keep` ms is cut out of the video. >15 s fails (the caller retries once). */
  async wait(cond, keep = 600) {
    const s = Date.now(); await cond(); const e = Date.now();
    if (e - s > keep + 150) this.cuts.push([s + keep, e - 30]);
    this.log.push({ at: +this.now.toFixed(2), label: `waited ${e - s} ms` });
  }
  async center(loc) { await loc.waitFor({ state: 'visible', timeout: 15000 }); const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; }
  async scrollBy(px, ms) { await this.page.evaluate(([d, m]) => window.__cur.scroll(d, m), [px / this.zoom, ms]); }
  /** Smooth scroll so the element's top sits `top` px from the top of the screen. */
  async scrollTo(loc, top = 215, ms = 900) { const { b } = await this.center(loc); if (Math.abs(b.y - top) > 6) await this.scrollBy(b.y - top, ms); }
  async move(loc, { ms, dx = 0, dy = 0 } = {}) {
    let { x, y, b } = await this.center(loc);
    if (y < 235 || y > 890) { await this.scrollBy(y - 540, 550); ({ x, y, b } = await this.center(loc)); }
    x = Math.min(x, b.x + 420) + dx; y += dy;
    const d = Math.hypot(x - this.pos[0], y - this.pos[1]);
    if (d > 2) await this.page.evaluate(([a, c, m]) => window.__cur.to(a, c, m), [x, y, ms ?? Math.min(750, 230 + d * .55)]);
    this.pos = [x, y]; await this.page.mouse.move(x, y);
  }
  ripple() { return this.page.evaluate(() => window.__cur.ripple()); }
  async click(loc, o) { await this.move(loc, o); await sleep(90); await this.ripple(); await this.page.mouse.click(...this.pos); await sleep(120); }
  async type(text, ms = CFG.typeMs) { for (const ch of text) { await this.page.keyboard.type(ch); await sleep(Math.max(8, ms - 6 + (Math.random() - .5) * 16)); } }
  async fill(loc, text, ms) { await this.click(loc); await this.type(text, ms); }
  async select(loc, value) { await this.move(loc); await this.ripple(); await sleep(180); await loc.selectOption(value); await sleep(250); }
  async stop(seconds) {
    await this.until(seconds + CFG.crossfade + .15); this.t1 = Date.now(); await sleep(120); await this.page.screencast.stop();
    const j = { id: this.id, seconds, t0: this.t0, t1: this.t1, natural: +this.now.toFixed(2), cuts: this.cuts, log: this.log, frames: this.frames };
    fs.writeFileSync(path.join(this.dir, 'meta.json'), JSON.stringify(j)); return j;
  }
}
export async function open({ lang = 'en', token, wav } = {}) {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', ...(wav ? [`--use-file-for-fake-audio-capture=${wav}%noloop`] : [])] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-IN', permissions: ['microphone'] });
  await ctx.addInitScript(([l, t]) => { try { if (!sessionStorage.__i) { sessionStorage.__i = 1; localStorage.setItem('taiyaar.lang', l); if (t) localStorage.setItem(t[0], t[1]); } } catch {} }, [lang, token]);
  return { browser, page: await ctx.newPage() };
}
