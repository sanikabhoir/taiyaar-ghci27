/**
 * API client. Every call goes to the Express API at VITE_API_URL (default http://localhost:8080; empty = the
 * same address as the page, for the one-port build) and carries the login token. A 401 means the session ended: the app is told to log out.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const API_URL = (import.meta.env.VITE_API_URL ?? "http://localhost:8080").replace(/\/+$/, "");

const TOKEN_KEY = "taiyaar.token";
export const tokenStore = {
  get: (): string | null => localStorage.getItem(TOKEN_KEY),
  set: (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY)),
};

export const LOGOUT_EVENT = "taiyaar:logout";
/** The demo's request limits were reached (detail: "rate_limited" or "daily_limit"); shown by BusyBanner. */
export const LIMIT_EVENT = "taiyaar:limit";

/** The language on her screen goes with every request, so an answer is never in the language she just left. */
const LANG_KEY = "taiyaar.lang";
const screenLang = () => (localStorage.getItem(LANG_KEY) === "en" ? "en" : "hi");

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const t = tokenStore.get();
  return { ...(t ? { Authorization: `Bearer ${t}` } : {}), "X-Taiyaar-Lang": screenLang(), ...extra };
}

async function send(url: string, init: RequestInit): Promise<Response> {
  const res = await fetch(API_URL + url, init);
  if (res.status === 401 && tokenStore.get() && !url.startsWith("/api/auth/")) {
    tokenStore.set(null);
    window.dispatchEvent(new Event(LOGOUT_EVENT));
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) window.dispatchEvent(new CustomEvent(LIMIT_EVENT, { detail: body.error }));
    throw new ApiError(res.status, body.error ?? "error", body.message ?? res.statusText);
  }
  return res;
}

async function json<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await send(url, {
    method,
    headers: headers(body === undefined ? {} : { "Content-Type": "application/json" }),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(url: string, signal?: AbortSignal) => json<T>("GET", url, undefined, signal),
  post: <T>(url: string, body?: unknown) => json<T>("POST", url, body),
  put: <T>(url: string, body?: unknown) => json<T>("PUT", url, body),
  patch: <T>(url: string, body?: unknown) => json<T>("PATCH", url, body),
  del: <T>(url: string) => json<T>("DELETE", url),
  async upload<T>(url: string, form: FormData): Promise<T> {
    return (await send(url, { method: "POST", headers: headers(), body: form })).json() as Promise<T>;
  },
  /** Files (PDF, audio) need the token too, so they are fetched, not linked. */
  async blob(url: string): Promise<Blob> {
    return (await send(url, { headers: headers() })).blob();
  },
};

export async function transcribe(blob: Blob, lang: string): Promise<string> {
  const form = new FormData();
  const type = blob.type.split(";")[0];
  const ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : type.includes("wav") ? "wav" : "webm";
  form.append("audio", new Blob([blob], { type: type || "audio/webm" }), `voice.${ext}`);
  form.append("lang", lang);
  return (await api.upload<{ text: string }>("/api/speech/transcribe", form)).text;
}

export async function synthesize(text: string, lang: string): Promise<Blob> {
  const res = await send("/api/speech/synthesize", { method: "POST", headers: headers({ "Content-Type": "application/json" }), body: JSON.stringify({ text, lang }) });
  return res.blob();
}

/** Save a fetched file (PDF) to the device. */
export async function download(url: string, filename: string) {
  const blob = await api.blob(url);
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
