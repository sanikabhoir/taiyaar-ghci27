// The fictional demo founder, and API helpers used to prepare a scene (never shown on screen).
export const WEB = process.env.WEB || 'http://localhost:15173';
export const USER = { login: 'sunita.demo@example.com', password: 'namkeen-demo-27' };
// one private account per scene, so scenes can be recorded side by side (only scene 3 shows its login)
export const setUser = (id) => { USER.login = id === '03-signup' ? 'sunita.demo@example.com' : `sunita.${id}@example.com`; };
export const VALUES = { name: 'Sunita', age: 28, isWoman: true, socialCategory: 'general', education: '12th pass', businessType: 'snacks', activity: 'namkeen making', area: 'urban', location: 'Nashik',
  capex: { fryer: 25000, packing_machine: 40000, utensils: 15000 }, extraItems: [], monthlyRent: 4000, monthlyWages: 6000, monthlyUtilities: 1500, monthlyOtherFixed: 500, monthlyHouseholdDrawings: 6000,
  pricePerUnit: 40, rawMaterialPerUnit: 22, dailyCapacity: 150, expectedUnitsPerDay: 80, existingLoans: false };
export async function call(method, url, body, token, lang = 'en') {
  const r = await fetch(WEB + url, { method, headers: { 'Content-Type': 'application/json', 'Accept-Language': lang, 'X-Lang': lang, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`${method} ${url}: ${r.status} ${JSON.stringify(j).slice(0, 200)}`), { status: r.status });
  return j;
}
export async function login() { return (await call('POST', '/api/auth/login', USER)).token; }
export async function removeAccount() { try { await call('DELETE', '/api/me', undefined, await login()); } catch (e) { if (e.status !== 401) throw e; } }
export async function ensureAccount({ registered = true } = {}) {
  let token;
  try { token = await login(); } catch { token = (await call('POST', '/api/auth/signup', { ...USER, lang: 'en', consent: true })).token; }
  await call('PATCH', '/api/me', { lang: 'en' }, token);
  const me = await call('GET', '/api/me', undefined, token);
  const fid = me.founder.id;
  if (registered && !me.registered) await call('PUT', `/api/business/${fid}`, { values: VALUES, complete: true }, token);
  return { token, fid, me };
}
