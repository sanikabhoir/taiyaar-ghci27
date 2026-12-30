// The live site, the fictional demo founder, and API helpers used to prepare a scene (never shown on screen).
export const WEB = process.env.WEB || 'https://taiyaar-web.onrender.com';
export const API = process.env.API || 'https://taiyaar-api.onrender.com';
export const COSTS = { packing_machine: 40000, utensils: 15000, monthlyRent: 4000, monthlyWages: 6000, monthlyUtilities: 1500, monthlyOtherFixed: 500, monthlyHouseholdDrawings: 6000, pricePerUnit: 40, rawMaterialPerUnit: 22, dailyCapacity: 150, expectedUnitsPerDay: 80 };
export const ANSWERS = ['I will make fresh namkeen and sell 80 packets a day to shops in my local market', 'I need about 3 lakh rupees'];
export async function call(method, url, body, token, lang = 'en') {
  const r = await fetch(API + url, { method, headers: { 'Content-Type': 'application/json', 'X-Lang': lang, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`${method} ${url}: ${r.status} ${JSON.stringify(j).slice(0, 200)}`), { status: r.status });
  return j;
}
/** 'demo': a private copy of Sunita's business (one per scene). 'new': an empty account, to register from the start. */
export async function newAccount(kind) {
  const token = (kind === 'demo' ? await call('POST', '/api/auth/demo', { lang: 'en' })
    : await call('POST', '/api/auth/signup', { login: `sunita.${Date.now()}@example.com`, password: 'namkeen-demo-27', lang: 'en', consent: true })).token;
  return { token, fid: (await call('GET', '/api/me', undefined, token)).founder.id };
}
export const remove = (token) => call('DELETE', '/api/me', undefined, token).catch(() => {});
