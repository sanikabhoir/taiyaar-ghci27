import { vi } from "vitest";

/** fetch mock: the first route whose key is contained in the URL (and method matches, if given) answers. A value with __status answers with that HTTP status. */
export function fetchRoutes(routes: Array<[string, unknown | ((body: unknown) => unknown), string?]>) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    const hit = routes.find(([k, , m]) => url.includes(k) && (!m || m === method));
    if (!hit) return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    const value = typeof hit[1] === "function" ? await (hit[1] as (b: unknown) => unknown)(body) : hit[1];
    // a route can fail on purpose: { __status: 500, error: "..." }
    const status = value && typeof value === "object" && "__status" in value ? Number((value as { __status: number }).__status) : 200;
    return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}
