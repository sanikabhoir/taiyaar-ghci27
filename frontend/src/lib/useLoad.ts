import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api, ApiError } from "./api";
import { useI18n } from "./i18n";
import { PAGE } from "./queries";

/**
 * Load data for a page through the shared cache: components (and StrictMode's double mount) that ask for the
 * same URL share one request, and a request is cancelled when the page or the language it was for is left.
 * `url` null = nothing to load yet.
 */
export function useLoad<T>(url: string | null, opts: { /** the answer is the same in both languages */ sameInAllLanguages?: boolean; /** never show an earlier copy (forms) */ fresh?: boolean } = {}) {
  const { lang } = useI18n();
  const qc = useQueryClient();
  const langKey = opts.sameInAllLanguages ? "" : lang;
  const q = useQuery<T, Error>({
    queryKey: [PAGE, url, langKey],
    enabled: url !== null,
    gcTime: opts.fresh ? 0 : undefined,
    queryFn: async ({ signal }) => {
      // StrictMode unmounts and mounts again in the same tick: wait for that before sending anything
      await Promise.resolve();
      signal.throwIfAborted();
      return api.get<T>(url!, signal);
    },
  });
  const { refetch } = q;
  const reload = useCallback(async () => void (await refetch()), [refetch]);
  const setData = useCallback((d: T) => qc.setQueryData([PAGE, url, langKey], d), [qc, url, langKey]);
  const error = q.error ? (q.error instanceof ApiError ? q.error : new ApiError(0, "network", String(q.error))) : null;
  return { data: q.data ?? null, error, loading: q.isFetching, reload, setData };
}
