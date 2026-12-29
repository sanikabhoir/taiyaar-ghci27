// node scripts/stills.mjs id:sec,sec ... -> .work/sheet.jpg : frames picked from the raw recording (video seconds), 3 per row
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { DIR } from './lib.mjs';
const fl = []; for (const a of process.argv.slice(2)) { const [id, ts] = a.split(':'); const d = path.join(DIR, '.work/frames', id), m = JSON.parse(fs.readFileSync(d + '/meta.json'));
  for (const s of ts.split(',')) { let t = m.t0 + s * 1000; for (const [x, y] of m.cuts) if (t >= x) t += y - x; fl.push(path.join(d, (m.frames.findLast((f) => f.t <= t) ?? m.frames[0]).n)); } }
const n = fl.length, c = Math.min(3, n), w = 880, h = 495;
execFileSync('ffmpeg', ['-v', 'error', '-y', ...fl.flatMap((f) => ['-i', f]), '-filter_complex', fl.map((_, i) => `[${i}]scale=${w}:${h}[s${i}]`).join(';') + ';' + (n > 1 ? fl.map((_, i) => `[s${i}]`).join('') + `xstack=inputs=${n}:fill=black:layout=${fl.map((_, i) => `${(i % c) * w}_${Math.floor(i / c) * h}`).join('|')}` : '[s0]null'), path.join(DIR, process.env.O || '.work/sheet.jpg')]);
