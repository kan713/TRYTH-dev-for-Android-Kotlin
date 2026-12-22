export interface ApiErrorEntry {
  at: number;
  method: string;
  path: string;
  status: number | null;
  kind: string;
  message: string;
}

let recent: readonly ApiErrorEntry[] = [];
const listeners = new Set<() => void>();

export function recordApiError(entry: ApiErrorEntry) {
  recent = [entry, ...recent.slice(0, 4)];
  listeners.forEach((listener) => listener());
}

export function getRecentApiErrors() {
  return recent;
}

export function subscribeApiErrorLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
