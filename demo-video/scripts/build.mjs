// node scripts/build.mjs [--only=id,id] [--no-final] [--final-only]  : frames -> lossless masters -> out/clips/*.mp4 -> out/taiyaar-demo.mp4 + timings.md
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { once } from 'node:events'; import { CFG, DIR } from './lib.mjs';
const W = path.join(DIR, '.work'), OUT = path.join(DIR, 'out'), F = CFG.fps, X = CFG.crossfade;
fs.mkdirSync(path.join(W, 'master'), { recursive: true }); fs.mkdirSync(path.join(OUT, 'clips'), { recursive: true });
const run = (a) => new Promise((ok, no) => { const p = spawn('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: ['pipe', 'inherit', 'inherit'] }); p.stdin.on('error', () => {}); p.on('close', (c) => (c ? no(new Error('ffmpeg ' + c)) : ok())); run.p = p; });
const ENC = ['-c:v', 'libx264', '-preset', CFG.preset, '-crf', String(CFG.crf), '-pix_fmt', 'yuv420p', '-r', String(F), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-movflags', '+faststart'];
const SIL = ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'];
const conf = (id) => CFG.scenes.find((s) => s.id === id.replace(/-alt$/, ''));
export const lenOf = (id) => conf(id).seconds + X; // each clip carries the crossfade overlap

async function master(id) {
  const dir = path.join(W, 'frames', id), m = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')), n = Math.round(lenOf(id) * F);
  const total = m.t1 - m.t0 - m.cuts.reduce((a, [s, e]) => a + e - s, 0), want = lenOf(id) * 1000, k = Math.max(1, (total - 60) / want); // k > 1: slightly faster to fit
  const real = (v) => { let t = m.t0 + v; for (const [s, e] of m.cuts) if (t >= s) t += e - s; return t; };
  const p = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(F), '-i', '-', '-vf', 'scale=1920:1080:in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', path.join(W, 'master', id + '.mkv')], { stdio: ['pipe', 'inherit', 'inherit'] });
  let j = 0, name = '', buf; for (let i = 0; i < n; i++) { const t = real((i * 1000 / F) * k); while (j + 1 < m.frames.length && m.frames[j + 1].t <= t) j++; if (m.frames[j].n !== name) { name = m.frames[j].n; buf = fs.readFileSync(path.join(dir, name)); } if (!p.stdin.write(buf)) await once(p.stdin, 'drain'); }
  p.stdin.end(); const [c] = await once(p, 'close'); if (c) throw new Error('master ' + id);
  await run(['-i', path.join(W, 'master', id + '.mkv'), ...SIL, '-shortest', '-t', String(lenOf(id)), ...ENC, path.join(OUT, 'clips', id + '.mp4')]);
  if (k > 1.001) console.log(`${id}: played ${k.toFixed(3)}x to fit`);
  fs.writeFileSync(path.join(W, 'master', id + '.json'), JSON.stringify({ k, log: m.log }));
}
const mmss = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
async function final(ids, file) {
  const a = ids.flatMap((id) => ['-i', path.join(W, 'master', id + '.mkv')]); let f = '', prev = '0:v', off = 0;
  ids.forEach((id, i) => { if (!i) return; off += conf(ids[i - 1]).seconds; f += `[${prev}][${i}:v]xfade=transition=fade:duration=${X}:offset=${off}[v${i}];`; prev = 'v' + i; });
  const total = ids.reduce((s, id) => s + conf(id).seconds, 0);
  await run([...a, ...SIL, '-filter_complex', f.slice(0, -1), '-map', `[${prev}]`, '-map', `${ids.length}:a`, '-t', String(total), ...ENC, path.join(OUT, file)]);
  return total;
}
const arg = (n) => process.argv.find((x) => x.startsWith(`--${n}`)), ids = CFG.scenes.map((s) => s.id);
const only = arg('final-only') ? [] : arg('only')?.split('=')[1].split(',') ?? [...ids, '02-problem-alt'];
for (let i = 0; i < only.length; i += 3) await Promise.all(only.slice(i, i + 3).map(master));
if (!arg('no-final')) {
  const total = await final(ids, 'taiyaar-demo.mp4');
  await final(ids.map((x) => (x === '02-problem' ? '02-problem-alt' : x)), 'taiyaar-demo-pmegp-1in3.mp4');
  let t = 0, md = `# Scene timings\n\nTotal ${mmss(total)}. Neighbouring scenes overlap in a ${X} s crossfade that begins at each scene's start time.\n\n| # | Scene | Start | End | Seconds |\n|---|---|---|---|---|\n`, ev = '';
  for (const [i, id] of ids.entries()) { const s = conf(id), j = JSON.parse(fs.readFileSync(path.join(W, 'master', id + '.json'))); md += `| ${i + 1} | ${s.name} | ${mmss(t)} | ${mmss(t + s.seconds)} | ${s.seconds} |\n`; const l = j.log.filter((x) => !x.label.startsWith('waited') && x.at / j.k <= s.seconds); if (l.length) ev += `\n**${i + 1}. ${s.name}**\n\n${l.map((x) => `- ${mmss(t + x.at / j.k)} ${x.label}`).join('\n')}\n`; t += s.seconds; }
  fs.writeFileSync(path.join(OUT, 'timings.md'), md + `\n## What happens when\n${ev}`); console.log('total', mmss(total));
}
