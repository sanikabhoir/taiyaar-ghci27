// node scripts/record.mjs [sceneId ...]   records the live site   -> .work/frames/<id>/
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url'; import { execFileSync } from 'node:child_process';
import { CFG, DIR, open, Scene } from './lib.mjs';
import { WEB, API, COSTS, ANSWERS, call, newAccount, remove } from './account.mjs';
const conf = (id) => CFG.scenes.find((s) => s.id === id);
const visible = (l) => l.waitFor({ state: 'visible', timeout: 30000 });
const noBusy = (p) => p.waitForFunction(() => !/Loading…|लोड हो रहा/.test(document.body.innerText), null, { timeout: 30000 });

async function frame(id, file, query = {}) {
  const { browser, page } = await open(); const c = conf(id);
  try {
    const u = pathToFileURL(path.join(DIR, 'frames', file)); for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    await page.goto(u.href); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
    const s = new Scene(id, page, 1);
    await s.start(); await page.evaluate(() => { document.body.classList.add('go'); window.start?.(); });
    return await s.stop(c.seconds);
  } finally { await browser.close(); }
}
/** account: 'demo' | 'new' | null (login page). Every account is deleted afterwards. */
async function app(id, { url, ready, prepare, account = 'demo', wav, pos }, run) {
  const auth = account && await newAccount(account); let browser, page;
  try {
    const extra = await prepare?.(auth);
    ({ browser, page } = await open({ token: auth && ['taiyaar.token', auth.token], wav }));
    await page.goto(WEB + url); await visible(ready(page)); await noBusy(page); await page.waitForLoadState('networkidle');
    const s = new Scene(id, page, CFG.zoom); if (pos) s.pos = pos; await s.overlay(); await page.waitForTimeout(700); await noBusy(page);
    await s.start(); await run(s, page, extra); return await s.stop(conf(id).seconds);
  } catch (e) { await page?.screenshot({ path: path.join(DIR, `.work/fail-${id}.png`) }).catch(() => {}); throw e; } finally {
    const t = auth?.token ?? await page?.evaluate(() => localStorage.getItem('taiyaar.token')).catch(() => null); await browser?.close(); if (t) await remove(t);
  }
}
/** Her downloaded report, page by page, in a plain viewer (the browser saves the file; this shows that same file). */
async function viewer(p, zoom, images, name) {
  await p.evaluate(([z, im, n]) => {
    const v = document.createElement('div'); v.id = '__v';
    v.style.cssText = `position:fixed;inset:0;z-index:2147483600;zoom:${1 / z};background:#3b3b40;overflow:hidden;opacity:0;transition:opacity .35s;font:500 26px system-ui;color:#fff`;
    v.innerHTML = `<div style="position:absolute;inset:0 0 auto;height:72px;line-height:72px;padding:0 36px;background:#26262a;z-index:2">${n}</div><div id="__p" style="position:absolute;top:100px;left:0;right:0;transition:transform 1.1s cubic-bezier(.6,0,.3,1)">${im.map((i) => `<img src="${i}" style="display:block;width:1240px;margin:0 auto 32px">`).join('')}</div>`;
    document.documentElement.append(v); return Promise.all([...v.querySelectorAll('img')].map((i) => i.decode())).then(() => { v.style.opacity = 1; });
  }, [zoom, images, name]);
}
const btn = (p, name, exact = true) => p.getByRole('button', { name, exact });
const nav = (p, href) => p.getByRole('navigation').locator(`a[href="${href}"]`);

const S = {
  'scene-01-intro': () => frame('scene-01-intro', 'intro.html'),
  'scene-02-problem': () => frame('scene-02-problem', 'problem.html', CFG.problem),
  'scene-12-architecture': () => frame('scene-12-architecture', 'architecture.html', { beat: CFG.architectureBeat }),
  'scene-13-outro': () => frame('scene-13-outro', 'outro.html'),

  'scene-03-try-demo': () => app('scene-03-try-demo', { url: '/login', account: null, pos: [1500, 860], ready: (p) => p.getByTestId('try-demo') }, async (s, p) => {
    await s.hold(800); await s.move(btn(p, 'Try the demo'), { ms: 900 }); s.mark('Try the demo'); await s.hold(400); await s.click(btn(p, 'Try the demo'));
    await s.wait(async () => { await visible(p.getByTestId('verdict')); await noBusy(p); }, 0); s.mark('dashboard opens'); await s.move(p.getByTestId('verdict'), { ms: 700 }); await s.hold(2000);
    await s.click(btn(p, 'हिंदी')); s.mark('Hindi'); await s.wait(async () => { await p.waitForFunction(() => /नमस्ते, सुनीता/.test(document.body.innerText) && /सुनीता जी/.test(document.body.innerText)); await noBusy(p); }, 0); await s.hold(1900);
    await s.click(btn(p, 'English')); s.mark('English'); await s.wait(async () => { await p.waitForFunction(() => /Ready/.test(document.querySelector('[data-testid=verdict]')?.innerText ?? '') && /Hello, Sunita/.test(document.body.innerText)); await noBusy(p); }, 0); await s.hold(1200);
  }),

  'scene-04-register': () => app('scene-04-register', { url: '/register', account: 'new', ready: (p) => p.getByRole('tab', { name: 'Answer in a chat' }) }, async (s, p) => {
    const log = p.getByTestId('chat-log'), ans = p.locator('#answer-text');
    const said = (n) => p.waitForFunction((k) => document.querySelectorAll('[data-testid=turn-text]').length >= k && !document.querySelector('[data-typing]'), n, { timeout: 30000 });
    const count = () => p.getByTestId('turn-text').count();
    const reply = async (text, ms) => { const n = await count(); await s.fill(ans, text, ms); await s.click(btn(p, 'Send')); await s.wait(() => said(n + 2), 500); };
    const tap = async (name) => { const n = await count(); await s.click(btn(p, name)); await s.wait(() => said(n + 2), 500); };
    await s.click(p.getByRole('tab', { name: 'Answer in a chat' })); s.mark('chat opens');
    await s.wait(() => visible(log), 300); await s.hold(500);
    await reply('My name is Sunita, I am 28 years old and I want to start a namkeen making unit in Nashik city', 50); s.mark('several fields noted');
    await s.move(p.getByTestId('turn-text').last()); await s.hold(1900);
    await reply('Yes'); s.mark('woman entrepreneur: yes');
    await reply('General'); await reply('12th pass'); s.mark('category and education');
    await reply('25,000 rupees'); s.mark('number read back'); await s.move(btn(p, 'Yes')); await s.hold(1300);
    await tap('Yes'); s.mark('read-back confirmed'); await s.hold(500);
    await s.click(p.getByRole('tab', { name: 'Fill a form' })); s.mark('form opens');
    const f = (k) => p.locator(`[id="f-${k}"]`);
    await s.wait(() => visible(f('name')), 300);
    if ((await f('name').inputValue()) !== 'Sunita' || (await f('capex.fryer').inputValue()) !== '25000') throw new Error('chat answers are not in the form');
    await s.move(f('name')); await s.hold(1100);
    await s.move(f('location')); await s.hold(600);
    const put = async (k, v) => { if ((await f(k).inputValue()) !== String(v)) { await s.move(f(k), { ms: 260 }); await s.ripple(); await p.mouse.click(...s.pos); await s.type(String(v), 34); await s.hold(80); } };
    await put('capex.packing_machine', 40000); await put('capex.utensils', 15000); s.mark('machines');
    for (const k of ['monthlyRent', 'monthlyWages', 'monthlyUtilities', 'monthlyOtherFixed', 'monthlyHouseholdDrawings']) await put(k, COSTS[k]); s.mark('monthly costs');
    for (const k of ['pricePerUnit', 'rawMaterialPerUnit', 'dailyCapacity', 'expectedUnitsPerDay']) await put(k, COSTS[k]); s.mark('prices and sales');
    await s.click(p.getByRole('radiogroup', { name: /loan/i }).getByText('No', { exact: true })); s.mark('no running loan');
    await s.hold(300); await s.click(btn(p, 'Submit and see the result')); s.mark('submit');
    await s.wait(() => visible(p.getByTestId('verdict')), 400); await noBusy(p); await s.scrollBy(-3000, 700); s.mark('result'); await s.move(p.getByTestId('verdict')); await s.hold(900);
  }),

  'scene-05-dashboard': () => app('scene-05-dashboard', { url: '/', ready: (p) => p.getByTestId('verdict') }, async (s, p) => {
    await s.hold(500); await s.move(p.getByTestId('verdict')); s.mark('verdict'); await s.hold(2300);
    await s.move(p.getByTestId('verdict-card').locator('dl > div').first()); s.mark('loan'); await s.hold(700);
    for (const i of [1, 2, 3]) { await s.move(p.getByTestId('verdict-card').locator('dl > div').nth(i)); await s.hold(450); }
    await s.scrollTo(p.getByTestId('card-schemes'), 330, 900); s.mark('four cards');
    for (const c of ['schemes', 'business', 'practice', 'growth']) { await s.move(p.getByTestId(`card-${c}`), { ms: 420 }); await s.hold(420); }
  }),

  'scene-06-business': () => app('scene-06-business', { url: '/business', ready: (p) => p.getByTestId('figures'), pos: [1650, 700], prepare: async ({ token, fid }) => {
    const q = await call('GET', `/api/quotation/${fid}`, undefined, token); for (const x of q.quotations) await call('DELETE', `/api/quotation/${fid}/${x.id}`, undefined, token);
    const dir = path.join(DIR, '.work/pdf'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const r = await fetch(`${API}/api/outputs/${fid}/report.pdf`, { headers: { Authorization: `Bearer ${token}` } }); if (!r.ok) throw new Error('pdf ' + r.status);
    fs.writeFileSync(path.join(dir, 'report.pdf'), Buffer.from(await r.arrayBuffer())); execFileSync('swift', [path.join(DIR, 'scripts/pdfpages.swift'), path.join(dir, 'report.pdf'), dir]);
    return [1, 2, 3].map((n) => 'data:image/png;base64,' + fs.readFileSync(path.join(dir, `page-${n}.png`)).toString('base64'));
  } }, async (s, p, pages) => {
    await s.hold(500);
    const fig = p.getByTestId('figures'); await s.scrollTo(fig, 290, 1100); s.mark('numbers table');
    await s.move(fig.locator('> div').nth(0), { dx: 60 }); await s.hold(1000);
    await s.move(fig.locator('> div').nth(4)); s.mark('loan row'); await s.hold(1000);
    await s.scrollBy(230, 1300); await s.move(fig.locator('> div').nth(7), { dx: 60 }); s.mark('instalment row'); await s.hold(1500);
    await s.scrollTo(p.getByTestId('stress'), 330, 1100); s.mark('stress tests');
    const li = p.getByTestId('stress').locator('li'); await s.move(li.nth(0)); s.mark('sales fall by 25%'); await s.hold(2200); await s.move(li.nth(1)); s.mark('three months late'); await s.hold(2700);
    const q = p.getByTestId('quotation'); await s.scrollTo(q, 230, 1000); s.mark('quotation check'); await s.hold(400);
    await s.click(btn(p, 'Sample 2: one item slightly dearer')); s.mark('sample 2');
    await s.wait(() => visible(p.getByTestId('quote-result')), 350); await p.waitForFunction(() => [...document.images].every((i) => i.complete));
    await s.scrollTo(p.getByTestId('quote-result'), 250, 1200); s.mark('quotation result');
    const rows = p.getByTestId('quote-result').locator('tbody tr'); await s.move(rows.nth(1)); s.mark('price difference caught'); await s.hold(2200);
    await s.move(p.getByTestId('quote-result').locator('ul li').first()); s.mark('finding'); await s.hold(1500);
    await s.scrollTo(p.getByTestId('downloads'), 400, 1000); s.mark('PDF buttons');
    await s.move(btn(p, 'Handover brief (PDF)')); await s.hold(700); await s.move(btn(p, 'Project report (PDF)')); await s.hold(300);
    const got = p.waitForEvent('download'); await s.click(btn(p, 'Project report (PDF)')); await s.wait(async () => { const d = await got; if (d.suggestedFilename() !== 'taiyaar-project-report-en.pdf') throw new Error('wrong file'); }, 300);
    await viewer(p, s.zoom, pages, 'taiyaar-project-report-en.pdf'); s.mark('project report opens'); await s.hold(1700);
    await p.evaluate(() => { document.getElementById('__p').style.transform = 'translateY(-' + (document.querySelectorAll('#__p img')[1].offsetTop) + 'px)'; }); s.mark('report page 2'); await s.hold(3200);
  }),

  'scene-07-schemes': () => app('scene-07-schemes', { url: '/schemes', ready: (p) => p.getByTestId('scheme-name'), pos: [1650, 700] }, async (s, p) => {
    await s.hold(400); await s.move(p.getByTestId('scheme-name')); s.mark('scheme'); await s.hold(700);
    const d = p.getByTestId('scheme-summary').locator('dl > div'); await s.move(d.nth(1)); s.mark('subsidy'); await s.hold(1500); await s.move(d.nth(2)); s.mark('own contribution'); await s.hold(1100);
    await s.scrollTo(p.getByTestId('scheme-notice'), 240, 1000); await s.move(p.getByTestId('scheme-notice').locator('p').nth(1)); s.mark('portal notice'); await s.hold(2400);
    const el = p.locator('section', { has: p.getByRole('heading', { name: /eligib/i }) }).last(); await s.scrollTo(el, 250, 1000); await s.move(el.locator('li').first()); s.mark('eligibility'); await s.hold(1700);
    await s.scrollTo(p.getByTestId('documents'), 230, 900); s.mark('documents'); const cb = p.getByTestId('documents').getByRole('checkbox');
    await s.click(cb.nth(0)); await s.click(cb.nth(1)); await s.hold(600);
    const step = p.getByTestId('todo').locator('li').filter({ hasText: 'District Industries Centre' }).first(); await s.scrollTo(step, 300, 1500); s.mark('next steps: DIC or KVIC website'); await s.move(step); await s.hold(3000);
    const ask = p.getByTestId('scheme-ask'); await s.scrollTo(ask, 250, 1000); s.mark('ask');
    await s.fill(p.locator('#scheme-q'), 'How much subsidy will I get, and when?', 45); await s.click(ask.locator('button[type=submit]'));
    await s.wait(() => visible(p.getByTestId('scheme-answer')), 400); s.mark('answer');
    await s.scrollTo(p.getByTestId('scheme-answer'), 230, 800); await s.move(p.getByTestId('scheme-answer').locator('p.text-lg')); await s.hold(4200);
    await s.move(p.getByTestId('scheme-sources').locator('a').first()); s.mark('source with page numbers'); await s.hold(3000);
  }),

  'scene-08-interview': () => app('scene-08-interview', { url: '/practice', ready: (p) => btn(p, 'Start practising'), prepare: ({ token, fid }) => call('POST', `/api/rehearsal/${fid}/restart`, undefined, token) }, async (s, p) => {
    const ans = p.locator('#practice-answer'), rated = (n) => visible(p.getByTestId('practice-rating').nth(n));
    await s.hold(900); await s.click(btn(p, 'Start practising')); s.mark('start'); await s.wait(() => visible(ans), 400);
    await s.move(p.getByTestId('officer-question')); s.mark('question 1'); await s.hold(1100);
    await s.fill(ans, ANSWERS[0], 48); await s.click(btn(p, 'Send'));
    await s.wait(() => rated(0)); s.mark('clear answer'); await s.scrollTo(p.getByTestId('practice-turns'), 230, 500); await s.move(p.getByTestId('practice-rating').first()); await s.hold(2100);
    await s.move(p.getByTestId('officer-question')); s.mark('question 2'); await s.hold(900);
    await s.fill(ans, ANSWERS[1]); await s.click(btn(p, 'Send'));
    await s.wait(() => rated(1)); s.mark('will worry the bank'); await s.move(p.getByTestId('practice-rating').nth(1)); await s.hold(1200); await s.move(p.getByTestId('practice-rating').nth(1), { dy: 48, dx: 160 }); s.mark('tip'); await s.hold(3000);
  }),

  'scene-09-growth': () => app('scene-09-growth', { url: '/growth', ready: (p) => p.getByTestId('chart-monthly').locator('svg').first(), pos: [1650, 700], prepare: ({ token, fid }) => call('POST', `/api/checkins/${fid}/reset`, undefined, token) }, async (s, p) => {
    const st = (n, k) => p.waitForFunction(([a]) => document.querySelector('[data-testid=latest-checkin]')?.innerText.includes(a) && !document.querySelector('form button[type=submit]')?.disabled, [`Week ${n}`], { timeout: 15000 });
    await s.hold(700); await s.scrollTo(p.getByTestId('chart-monthly'), 230, 1000); s.mark('12-month chart'); await s.move(p.getByTestId('chart-monthly').locator('svg').first(), { dy: 60 }); await s.hold(1900);
    await s.scrollTo(p.getByTestId('chart-yearly-sales'), 230, 1100); s.mark('5-year charts'); await s.hold(1200); await s.scrollBy(300, 1000); await s.hold(900);
    await s.scrollTo(p.locator('#ci-units'), 480, 1100); s.mark('weekly check-in');
    await s.fill(p.locator('#ci-units'), '270'); await s.hold(200); await s.click(btn(p, 'Save and check')); await s.wait(() => st(1));
    await s.scrollTo(p.getByTestId('latest-checkin'), 260, 700); s.mark('good week'); await s.move(p.getByTestId('checkin-status').first(), { dx: 110 }); await s.hold(2500);
    await s.scrollTo(p.locator('#ci-units'), 560, 900); await s.fill(p.locator('#ci-units'), '130'); await s.select(p.locator('#ci-problem'), 'raw_material_costly'); await s.hold(350);
    await s.click(btn(p, 'Save and check')); await s.wait(() => st(2)); await s.scrollTo(p.getByTestId('latest-checkin'), 260, 800); s.mark('low week');
    await s.move(p.getByTestId('checkin-status').first(), { dx: 110 }); await s.hold(1300); await s.move(p.getByTestId('checkin-fix')); s.mark('advice'); await s.hold(2400);
  }),

  'scene-10-hindi': () => app('scene-10-hindi', { url: '/', ready: (p) => p.getByTestId('verdict') }, async (s, p) => {
    await s.hold(300); await s.click(btn(p, 'हिंदी')); s.mark('hindi on');
    await s.wait(async () => { await p.waitForFunction(() => /नमस्ते, सुनीता/.test(document.body.innerText) && /सुनीता जी/.test(document.body.innerText)); await noBusy(p); }, 0);
    await s.move(p.getByTestId('verdict')); await s.hold(1500); await s.hold(400);
    await s.click(nav(p, '/business')); await s.wait(async () => { await visible(p.getByTestId('figures')); await noBusy(p); }, 300); s.mark('business in Hindi'); await s.hold(300);
    await s.scrollTo(p.getByTestId('figures'), 290, 1100); await s.hold(1500);
    await s.click(nav(p, '/schemes')); await s.wait(async () => { await visible(p.getByTestId('scheme-name')); await noBusy(p); }, 300); s.mark('schemes in Hindi'); await s.hold(1300); await s.scrollBy(420, 1000); await s.hold(900);
  }),

  'scene-11-voice': () => app('scene-11-voice', { url: '/practice', wav: path.join(DIR, '.work/mic.wav'), ready: (p) => p.locator('#practice-answer'), pos: [1200, 800],
    prepare: async ({ token, fid }) => {
      const w = path.join(DIR, '.work/mic.wav');
      if (!fs.existsSync(w)) { const r = await fetch(API + '/api/speech/synthesize', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'I will put in 6800 rupees from my own savings.', lang: 'en' }) }); if (!r.ok) throw new Error('tts ' + r.status); fs.writeFileSync(w, Buffer.from(await r.arrayBuffer())); }
      await call('POST', `/api/rehearsal/${fid}/restart`, undefined, token); await call('POST', `/api/rehearsal/${fid}/start`, undefined, token);
      for (const text of ANSWERS) await call('POST', `/api/rehearsal/${fid}/answer`, { text }, token);
    } }, async (s, p) => {
    const q = p.getByTestId('practice-question'); await s.scrollTo(q, 480, 300); s.mark('question');
    await s.click(btn(q, 'Listen')); await s.wait(() => visible(btn(q, 'Stop')), 250); s.mark('listening to the question'); await s.hold(1500); await s.click(btn(q, 'Stop'));
    const mic = q.locator('button[aria-pressed]'); await s.move(mic); s.mark('Speak'); await s.ripple(); await p.mouse.down(); await s.hold(120); await p.mouse.up(); await s.hold(3900); await s.ripple(); await p.mouse.down(); await p.mouse.up();
    await s.wait(() => visible(p.getByTestId('practice-rating').nth(2)), 500); s.mark('spoken answer rated'); await s.move(p.getByTestId('practice-rating').nth(2), { ms: 400 }); await s.hold(1200);
  }),
};

const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(S);
for (const id of ids) {
  let m;
  for (let k = 1; ; k++) { try { m = await S[id](); break; } catch (e) { console.log(`${id} attempt ${k} failed: ${e.message.split('\n')[0]}`); if (k === 2) throw e; } }
  console.log(`${id}: natural ${m.natural}s, target ${m.seconds}s, frames ${m.frames.length}, cuts ${m.cuts.map(([a, b]) => ((b - a) / 1000).toFixed(1)).join('+') || 0}`);
  for (const l of m.log) if (!l.label.startsWith('waited') || parseInt(l.label.slice(7)) > 900) console.log(`   ${l.at}s ${l.label}`);
}
