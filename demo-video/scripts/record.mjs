// node scripts/record.mjs [sceneId ...]   (servers.sh must be running)   -> .work/frames/<id>/
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { CFG, DIR, open, Scene } from './lib.mjs';
import { WEB, USER, setUser, VALUES, call, ensureAccount, removeAccount } from './account.mjs';
const conf = (id) => CFG.scenes.find((s) => s.id === id);
const visible = (l) => l.waitFor({ state: 'visible', timeout: 15000 });
const noBusy = (p) => p.waitForFunction(() => !/Loading…|लोड हो रहा/.test(document.body.innerText), null, { timeout: 15000 });

async function frame(id, file, query = {}) {
  const { browser, page } = await open(); const c = conf(id.replace(/-alt$/, ''));
  try {
    const u = pathToFileURL(path.join(DIR, 'frames', file)); for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    await page.goto(u.href); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
    const s = new Scene(id, page, 1);
    await s.start(); await page.evaluate(() => { document.body.classList.add('go'); window.start?.(); });
    return await s.stop(c.seconds);
  } finally { await browser.close(); }
}
async function app(id, { url, ready, prepare, lang = 'en', registered = true, anonymous = false, wav, pos, fresh = false }, run) {
  let auth = null;
  if (fresh) await removeAccount();
  if (!anonymous) { auth = await ensureAccount({ registered }); await prepare?.(auth); if (lang !== 'en') await call('PATCH', '/api/me', { lang }, auth.token); } else await prepare?.();
  const { browser, page } = await open({ lang, token: auth && ['taiyaar.token', auth.token], wav });
  try {
    await page.goto(WEB + url); await visible(ready(page)); await noBusy(page);
    const s = new Scene(id, page, CFG.zoom); if (pos) s.pos = pos; await s.overlay(); await page.waitForTimeout(700); await noBusy(page);
    await s.start(); await run(s, page, auth); return await s.stop(conf(id).seconds);
  } catch (e) { await page.screenshot({ path: path.join(DIR, `.work/fail-${id}.png`) }).catch(() => {}); throw e; } finally { await browser.close(); }
}
const btn = (p, name, exact = true) => p.getByRole('button', { name, exact });
const nav = (p, name) => p.getByRole('navigation').getByRole('link', { name, exact: true });

const S = {
  '01-intro': () => frame('01-intro', 'intro.html'),
  '02-problem': () => frame('02-problem', 'problem.html', { beat: CFG.problem.beat, ...CFG.problem.main }),
  '02-problem-alt': () => frame('02-problem-alt', 'problem.html', { beat: CFG.problem.beat, ...CFG.problem.alt }),
  '12-architecture': () => frame('12-architecture', 'architecture.html', { beat: CFG.architectureBeat }),
  '13-outro': () => frame('13-outro', 'outro.html'),

  '03-signup': () => app('03-signup', { url: '/login', anonymous: true, prepare: removeAccount, ready: (p) => p.getByRole('tab', { name: 'Sign up' }) }, async (s, p) => {
    await s.hold(300);
    await s.click(p.getByRole('tab', { name: 'Sign up' })); s.mark('sign up tab');
    await s.fill(p.locator('#login'), USER.login, 50);
    await s.fill(p.locator('#password'), USER.password, 50);
    await s.click(p.getByRole('checkbox'), { dx: 0 }); s.mark('consent');
    await s.click(btn(p, 'Create account')); s.mark('create account');
    await s.wait(() => visible(p.getByTestId('register-cta'))); await s.hold(900);
    await s.click(btn(p, 'हिंदी')); s.mark('hindi'); await s.move(p.getByTestId('register-cta'), { dy: 170 }); await s.hold(1300);
    await s.click(btn(p, 'English')); s.mark('english'); await s.hold(900);
  }),

  '04-register': () => app('04-register', { url: '/register', registered: false, ready: (p) => p.getByRole('tab', { name: 'Answer in a chat' }), fresh: true }, async (s, p) => {
    const log = p.getByTestId('chat-log'), ans = p.locator('#answer-text');
    const said = (n) => p.waitForFunction((k) => document.querySelectorAll('[data-testid=turn-text]').length >= k && !document.querySelector('[data-typing]'), n, { timeout: 15000 });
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
    await s.move(f('name')); await s.hold(1300);
    await s.move(f('location')); await s.hold(500);
    const put = async (k, v) => { if ((await f(k).inputValue()) !== String(v)) { await s.fill(f(k), String(v), 38); } };
    await put('capex.packing_machine', 40000); await put('capex.utensils', 15000); s.mark('machines');
    for (const k of ['monthlyRent', 'monthlyWages', 'monthlyUtilities', 'monthlyOtherFixed', 'monthlyHouseholdDrawings']) await put(k, VALUES[k]); s.mark('monthly costs');
    for (const k of ['pricePerUnit', 'rawMaterialPerUnit', 'dailyCapacity', 'expectedUnitsPerDay']) await put(k, VALUES[k]); s.mark('prices and sales');
    await s.click(p.getByRole('radiogroup', { name: /loan/i }).getByText('No', { exact: true })); s.mark('no running loan');
    await s.hold(300); await s.click(btn(p, 'Submit and see the result')); s.mark('submit');
    await s.wait(() => visible(p.getByTestId('verdict')), 400); await noBusy(p); await s.scrollBy(-3000, 700); s.mark('result'); await s.move(p.getByTestId('verdict')); await s.hold(900);
  }),

  '05-dashboard': () => app('05-dashboard', { url: '/', ready: (p) => p.getByTestId('verdict') }, async (s, p) => {
    await s.hold(500); await s.move(p.getByTestId('verdict')); s.mark('verdict'); await s.hold(2300);
    await s.move(p.getByTestId('verdict-card').locator('dl > div').first()); s.mark('loan'); await s.hold(700);
    for (const i of [1, 2, 3]) { await s.move(p.getByTestId('verdict-card').locator('dl > div').nth(i)); await s.hold(450); }
    await s.scrollTo(p.getByTestId('card-schemes'), 330, 900); s.mark('four cards');
    for (const c of ['schemes', 'business', 'practice', 'growth']) { await s.move(p.getByTestId(`card-${c}`), { ms: 420 }); await s.hold(420); }
  }),

  '06-business': () => app('06-business', { url: '/business', ready: (p) => p.getByTestId('figures'), pos: [1650, 700], prepare: async ({ token, fid }) => {
    const q = await call('GET', `/api/quotation/${fid}`, undefined, token); for (const x of q.quotations) await call('DELETE', `/api/quotation/${fid}/${x.id}`, undefined, token); await call('GET', `/api/outputs/${fid}/summary`, undefined, token);
  } }, async (s, p) => {
    await visible(p.getByTestId('biz-headline')); await s.hold(900);
    const fig = p.getByTestId('figures'); await s.scrollTo(fig, 290, 1300); s.mark('numbers table');
    await s.move(fig.locator('> div').nth(0), { dx: 60 }); await s.hold(1400);
    await s.move(fig.locator('> div').nth(4)); s.mark('loan row'); await s.hold(1400);
    await s.scrollBy(260, 2200); await s.move(fig.locator('> div').nth(7), { dx: 60 }); s.mark('instalment rows'); await s.hold(1700);
    await s.scrollTo(p.getByTestId('stress'), 330, 1300); s.mark('stress tests');
    const li = p.getByTestId('stress').locator('li'); await s.move(li.nth(0)); await s.hold(2100); await s.move(li.nth(1)); await s.hold(2700);
    const q = p.getByTestId('quotation'); await s.scrollTo(q, 230, 1200); s.mark('quotation check'); await s.hold(900);
    await s.click(btn(p, 'Sample 2: one item slightly dearer')); s.mark('sample 2');
    await s.wait(() => visible(p.getByTestId('quote-result'))); await p.waitForFunction(() => [...document.images].every((i) => i.complete));
    await s.scrollTo(p.locator('figure'), 260, 900); await s.hold(1500);
    await s.scrollTo(p.getByTestId('quote-result'), 260, 1200); s.mark('quotation result');
    const rows = p.getByTestId('quote-result').locator('tbody tr'); await s.move(rows.nth(1)); await s.hold(2600);
    await s.move(p.getByTestId('quote-result').locator('ul li').first()); s.mark('finding'); await s.hold(1900);
    await s.scrollTo(p.getByTestId('downloads'), 400, 1100); s.mark('PDF buttons');
    await s.move(btn(p, 'Project report (PDF)')); await s.hold(1300); await s.move(btn(p, 'Handover brief (PDF)')); await s.hold(1200);
  }),

  '07-schemes': () => app('07-schemes', { url: '/schemes', ready: (p) => p.getByTestId('scheme-name'), pos: [1650, 700] }, async (s, p) => {
    await s.hold(600); await s.move(p.getByTestId('scheme-name')); s.mark('scheme'); await s.hold(900);
    const d = p.getByTestId('scheme-summary').locator('dl > div'); await s.move(d.nth(1)); s.mark('subsidy'); await s.hold(1500); await s.move(d.nth(2)); await s.hold(900);
    const el = p.locator('section', { has: p.getByRole('heading', { name: /eligib/i }) }).last(); await s.scrollTo(el, 260, 900); await s.move(el.locator('li').first()); s.mark('eligibility'); await s.hold(1900);
    await s.scrollTo(p.getByTestId('documents'), 230, 1100); s.mark('documents'); const cb = p.getByTestId('documents').getByRole('checkbox');
    await s.click(cb.nth(0)); await s.click(cb.nth(1)); await s.hold(900);
    await s.scrollTo(p.getByTestId('todo'), 230, 1300); s.mark('next steps'); await s.move(p.getByTestId('todo').locator('li').first()); await s.hold(2600); await s.scrollBy(330, 1500); await s.hold(1000);
    const ask = p.getByTestId('scheme-ask'); await s.scrollTo(ask, 250, 1100); s.mark('ask');
    await s.fill(p.locator('#scheme-q'), 'How much subsidy will I get, and when?'); await s.click(p.getByTestId('scheme-ask').locator('button[type=submit]'));
    await s.wait(() => visible(p.getByTestId('scheme-answer')), 500); s.mark('answer');
    await s.scrollTo(p.getByTestId('scheme-answer'), 230, 900); await s.move(p.getByTestId('scheme-answer').locator('p.text-lg')); await s.hold(3600);
    await s.move(p.getByTestId('scheme-sources')); s.mark('source'); await s.hold(1800);
  }),

  '08-interview': () => app('08-interview', { url: '/practice', ready: (p) => btn(p, 'Start practising'), prepare: ({ token, fid }) => call('POST', `/api/rehearsal/${fid}/restart`, undefined, token) }, async (s, p) => {
    const ans = p.locator('#practice-answer'), rated = (n) => visible(p.getByTestId('practice-rating').nth(n));
    await s.hold(900); await s.click(btn(p, 'Start practising')); s.mark('start'); await s.wait(() => visible(ans), 400);
    await s.move(p.getByTestId('officer-question')); s.mark('question 1'); await s.hold(1100);
    await s.fill(ans, 'I will make fresh namkeen and sell 80 packets a day to shops in my local market', 48); await s.click(btn(p, 'Send'));
    await s.wait(() => rated(0)); s.mark('clear answer'); await s.scrollTo(p.getByTestId('practice-turns'), 230, 500); await s.move(p.getByTestId('practice-rating').first()); await s.hold(2100);
    await s.move(p.getByTestId('officer-question')); s.mark('question 2'); await s.hold(900);
    await s.fill(ans, 'I need about 3 lakh rupees'); await s.click(btn(p, 'Send'));
    await s.wait(() => rated(1)); s.mark('will worry the bank'); await s.move(p.getByTestId('practice-rating').nth(1)); await s.hold(1200); await s.move(p.getByTestId('practice-rating').nth(1), { dy: 48, dx: 160 }); s.mark('tip'); await s.hold(3000);
  }),

  '09-growth': () => app('09-growth', { url: '/growth', ready: (p) => p.getByTestId('chart-monthly').locator('svg').first(), pos: [1650, 700], prepare: ({ token, fid }) => call('POST', `/api/checkins/${fid}/reset`, undefined, token) }, async (s, p) => {
    const st = (n, k) => p.waitForFunction(([a]) => document.querySelector('[data-testid=latest-checkin]')?.innerText.includes(a) && !document.querySelector('form button[type=submit]')?.disabled, [`Week ${n}`], { timeout: 15000 });
    await s.hold(700); await s.scrollTo(p.getByTestId('chart-monthly'), 230, 1000); s.mark('12-month chart'); await s.move(p.getByTestId('chart-monthly').locator('svg').first(), { dy: 60 }); await s.hold(1900);
    await s.scrollTo(p.getByTestId('chart-yearly-sales'), 230, 1100); s.mark('5-year charts'); await s.hold(1200); await s.scrollBy(300, 1000); await s.hold(900);
    await s.scrollTo(p.locator('#ci-units'), 480, 1100); s.mark('weekly check-in');
    await s.fill(p.locator('#ci-units'), '270'); await s.hold(200); await s.click(btn(p, 'Save and check')); await s.wait(() => st(1));
    await s.scrollTo(p.getByTestId('latest-checkin'), 260, 700); s.mark('good week'); await s.move(p.getByTestId('checkin-status').first()); await s.hold(2500);
    await s.scrollTo(p.locator('#ci-units'), 560, 900); await s.fill(p.locator('#ci-units'), '130'); await s.select(p.locator('#ci-problem'), 'low_orders'); await s.hold(350);
    await s.click(btn(p, 'Save and check')); await s.wait(() => st(2)); await s.scrollTo(p.getByTestId('latest-checkin'), 260, 800); s.mark('low week');
    await s.move(p.getByTestId('checkin-status').first()); await s.hold(1300); await s.move(p.getByTestId('checkin-fix')); s.mark('advice'); await s.hold(2400);
  }),

  '10-hindi': () => app('10-hindi', { url: '/', ready: (p) => p.getByTestId('verdict') }, async (s, p) => {
    await s.hold(300); await s.click(btn(p, 'हिंदी')); s.mark('hindi on');
    await s.wait(async () => { await p.waitForFunction(() => /[ऀ-ॿ]/.test(document.querySelector('[data-testid=verdict]')?.innerText ?? '')); await noBusy(p); }, 300);
    await s.move(p.getByTestId('verdict')); await s.hold(1500); await s.scrollBy(330, 800); await s.hold(700);
    await s.click(nav(p, 'अपना कारोबार जानें')); await s.wait(async () => { await visible(p.getByTestId('figures')); await noBusy(p); }, 300); s.mark('business in Hindi'); await s.hold(600);
    await s.scrollTo(p.getByTestId('figures'), 290, 1100); await s.hold(1500);
    await s.click(p.getByRole('navigation').locator('a[href="/schemes"]')); await s.wait(async () => { await visible(p.getByTestId('scheme-name')); await noBusy(p); }, 300); s.mark('schemes in Hindi'); await s.hold(1300); await s.scrollBy(420, 1200); await s.hold(1000);
  }),

  '11-voice': () => app('11-voice', { url: '/practice', wav: path.join(DIR, '.work/mic.wav'), ready: (p) => p.locator('#practice-answer'), pos: [1200, 800],
    prepare: async ({ token, fid }) => {
      const w = path.join(DIR, '.work/mic.wav');
      if (!fs.existsSync(w)) { const r = await fetch(WEB + '/api/speech/synthesize', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'I will put in 6800 rupees from my own savings.', lang: 'en' }) }); if (!r.ok) throw new Error('tts ' + r.status); fs.writeFileSync(w, Buffer.from(await r.arrayBuffer())); }
      let v = await call('GET', `/api/rehearsal/${fid}`, undefined, token); if (v.state?.turns?.length === 2) return;
      await call('POST', `/api/rehearsal/${fid}/restart`, undefined, token); await call('POST', `/api/rehearsal/${fid}/start`, undefined, token);
      for (const text of ['I will make fresh namkeen and sell 80 packets a day to shops in my local market', 'I need about 3 lakh rupees']) await call('POST', `/api/rehearsal/${fid}/answer`, { text }, token);
    } }, async (s, p) => {
    const q = p.getByTestId('practice-question'); await s.scrollTo(q, 480, 300); s.mark('question');
    await s.click(btn(q, 'Listen')); await s.wait(() => visible(btn(q, 'Stop')), 250); s.mark('listening to the question'); await s.hold(1500); await s.click(btn(q, 'Stop'));
    const mic = q.locator('button[aria-pressed]'); await s.move(mic); s.mark('Speak'); await s.ripple(); await p.mouse.down(); await s.hold(120); await p.mouse.up(); await s.hold(3900); await s.ripple(); await p.mouse.down(); await p.mouse.up();
    await s.wait(() => visible(p.getByTestId('practice-rating').nth(2)), 500); s.mark('spoken answer rated'); await s.move(p.getByTestId('practice-rating').nth(2), { ms: 400 }); await s.hold(1200);
  }),
};

const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(S);
for (const id of ids) {
  let m; setUser(id);
  for (let k = 1; ; k++) { try { m = await S[id](); break; } catch (e) { console.log(`${id} attempt ${k} failed: ${e.message.split('\n')[0]}`); if (k === 2) throw e; } }
  console.log(`${id}: natural ${m.natural}s, target ${m.seconds}s, frames ${m.frames.length}, cuts ${m.cuts.map(([a, b]) => ((b - a) / 1000).toFixed(1)).join('+') || 0}`);
  for (const l of m.log) if (!l.label.startsWith('waited') || parseInt(l.label.slice(7)) > 900) console.log(`   ${l.at}s ${l.label}`);
}
