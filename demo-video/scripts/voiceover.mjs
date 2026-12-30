// node scripts/voiceover.mjs : config/voiceover.json + config/scenes.json -> ../docs/VOICEOVER.md. Fails if a scene has under 1 s spare at 2 words a second.
import fs from 'node:fs'; import path from 'node:path'; import { CFG, DIR } from './lib.mjs';
const T = JSON.parse(fs.readFileSync(path.join(DIR, 'config/voiceover.json'), 'utf8'));
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
let t = 0, bad = 0, all = 0, md = '';
CFG.scenes.forEach((s, i) => {
  const n = T[i].replace(/\.\.\./g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length, spare = s.seconds - n / 2; all += n;
  if (spare < 1) { bad++; console.log('TOO LONG', s.name, n, spare); }
  if (/[₹\d*#_]/.test(T[i])) { bad++; console.log('digit or markdown in', s.name); }
  md += `\n### Scene ${i + 1}: ${s.name}\n\n**${mmss(t)} – ${mmss(t + s.seconds)}** · ${s.seconds} seconds · ${n} words · ${spare} ${spare === 1 ? "second" : "seconds"} spare\n\n${T[i]}\n`; t += s.seconds;
});
fs.writeFileSync(path.join(DIR, '../docs/VOICEOVER.md'), `# Voice-over script

For the demo video \`taiyaar-demo.mp4\` (${mmss(t)}). ${all} words, counted at 2 words a second. "..." marks a short pause.

## A. Scene by scene
${md}
## B. Paste into Google AI Studio

Copy everything inside the box.

\`\`\`text
${T.join('\n\n')}
\`\`\`
`);
console.log(all, 'words', mmss(t), bad ? 'PROBLEMS' : 'all scenes fit'); process.exit(bad ? 1 : 0);
