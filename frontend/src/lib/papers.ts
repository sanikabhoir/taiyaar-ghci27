/** Which papers she has ticked on the checklist: ids only, on this phone, removed with her account. */
const key = (founderId: string) => `taiyaar.papers.${founderId}`;

export const papers = {
  get: (founderId: string): string[] => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(key(founderId)) ?? "[]");
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  },
  set: (founderId: string, ids: string[]) => {
    try {
      localStorage.setItem(key(founderId), JSON.stringify(ids));
    } catch {
      /* storage is full or blocked: the ticks last until she leaves the page */
    }
  },
  clear: (founderId: string) => localStorage.removeItem(key(founderId)),
};
