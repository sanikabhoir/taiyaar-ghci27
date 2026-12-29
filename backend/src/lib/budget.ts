/**
 * Daily ceiling on paid provider calls (LLM, speech) for the WHOLE app, whoever makes them. Counted in MongoDB,
 * so it survives restarts (free hosts sleep and restart) and is shared by every server on the same database.
 * Over the limit the call is refused before it is sent: texts fall back to the built-in templates where one
 * exists, otherwise the app answers 429 "daily_limit".
 */
import { Usage } from "../db/models.js";
import { HttpError } from "./http.js";

export function budgetedFetch(kind: string, dailyLimit: number, inner: typeof fetch = fetch): typeof fetch {
  return async (url, init) => {
    if (init?.method === "POST") {
      const day = new Date().toISOString().slice(0, 10);
      const row = await Usage.findOneAndUpdate({ _id: `${day}:${kind}` }, { $inc: { calls: 1 } }, { upsert: true, returnDocument: "after" }).lean<{ calls: number }>();
      if ((row?.calls ?? 1) > dailyLimit) throw new HttpError(429, "daily_limit", "the demo's daily limit is reached; try again tomorrow");
    }
    return inner(url, init);
  };
}
