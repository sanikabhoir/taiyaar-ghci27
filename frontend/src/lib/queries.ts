/** The one query cache: requests with the same key are shared, and cancelled when nothing needs them. */
import { QueryClient } from "@tanstack/react-query";

export const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      // staleTime 0: a page she comes back to shows its last data at once and is refreshed behind it
      queries: { retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: "always" },
    },
  });

/** Keys of page data start with this, so "her profile changed" can refresh all of it at once. */
export const PAGE = "page";

/** Her profile, plan or account changed: drop every page not on the screen, refresh what is on it. */
export function refreshPages(qc: QueryClient) {
  qc.removeQueries({ queryKey: [PAGE], type: "inactive" });
  void qc.invalidateQueries({ queryKey: [PAGE] });
}
