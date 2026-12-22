export interface BreadcrumbEntry {
  at: number;
  name: string;
}

export const BREADCRUMB_CAPACITY = 200;
export const BREADCRUMB_NAME_MAX_LENGTH = 64;

function sanitize(entry: unknown): BreadcrumbEntry | null {
  if (!entry || typeof entry !== 'object' || !('at' in entry) || !('name' in entry)) return null;
  const { at, name } = entry;
  if (typeof at !== 'number' || !Number.isFinite(at) || typeof name !== 'string') return null;
  const trimmed = name.trim().slice(0, BREADCRUMB_NAME_MAX_LENGTH);
  return trimmed ? { at, name: trimmed } : null;
}

export function appendBreadcrumb(
  entries: readonly BreadcrumbEntry[],
  entry: BreadcrumbEntry,
  capacity: number = BREADCRUMB_CAPACITY,
): BreadcrumbEntry[] {
  const clean = sanitize(entry);
  if (!clean) return entries as BreadcrumbEntry[];
  if (capacity <= 0) return [];
  const next = entries.slice(Math.max(0, entries.length + 1 - capacity));
  next.push(clean);
  return next;
}

export function serializeBreadcrumbs(entries: readonly BreadcrumbEntry[]): string {
  return JSON.stringify(entries);
}

export function parseBreadcrumbs(raw: string | null | undefined): BreadcrumbEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: BreadcrumbEntry[] = [];
    for (let i = parsed.length - 1; i >= 0 && result.length < BREADCRUMB_CAPACITY; i--) {
      const clean = sanitize(parsed[i]);
      if (clean) result.push(clean);
    }
    return result.reverse();
  } catch {
    return [];
  }
}
