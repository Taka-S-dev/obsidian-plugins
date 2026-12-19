// How often and how lately each link was opened from the finder, to put the ones in daily use
// first. Pure module, unit-testable.

/** Link key (see linkKey) -> times it was opened, newest first, in milliseconds. */
export type LinkUses = Record<string, number[]>;

/** Opens kept per link: enough to tell daily use from a one-off. */
const TIMES_KEPT = 10;
/** Links kept in all, the least used dropped first. */
export const LINKS_KEPT = 200;

const DAY = 24 * 60 * 60 * 1000;

/** What one open is worth: an open this week counts far more than one months ago. */
function weight(age: number): number {
  if (age < 4 * DAY) return 100;
  if (age < 14 * DAY) return 70;
  if (age < 31 * DAY) return 50;
  if (age < 90 * DAY) return 30;
  return 10;
}

/** A link's standing: its recent opens, each weighed by how long ago it was. */
export function useScore(times: readonly number[] | undefined, now: number): number {
  return (times ?? []).reduce((sum, t) => sum + weight(now - t), 0);
}

/** The uses after opening key at now, keeping the LINKS_KEPT links that score highest. */
export function recordUse(uses: LinkUses, key: string, now: number): LinkUses {
  const next: LinkUses = { ...uses, [key]: [now, ...(uses[key] ?? [])].slice(0, TIMES_KEPT) };
  const keys = Object.keys(next);
  if (keys.length <= LINKS_KEPT) return next;
  const kept = keys.sort((a, b) => useScore(next[b], now) - useScore(next[a], now) || next[b][0] - next[a][0]).slice(0, LINKS_KEPT);
  return Object.fromEntries(kept.map((k) => [k, next[k]]));
}

/** The keys given, the most used first; those never opened are left out. */
export function mostUsed(keys: readonly string[], uses: LinkUses, now: number): string[] {
  return keys
    .filter((k) => (uses[k]?.length ?? 0) > 0)
    .sort((a, b) => useScore(uses[b], now) - useScore(uses[a], now) || uses[b][0] - uses[a][0]);
}

/**
 * Uses read back from saved data, dropping anything malformed. An older list of recently
 * opened keys, with no times, counts as one open each a minute apart, so its order survives.
 */
export function loadUses(saved: unknown, recent: unknown, now: number): LinkUses {
  const uses: LinkUses = {};
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const [key, times] of Object.entries(saved)) {
      if (!Array.isArray(times)) continue;
      const valid = times.filter((t): t is number => typeof t === "number" && Number.isFinite(t)).slice(0, TIMES_KEPT);
      if (valid.length > 0) uses[key] = valid;
    }
    return uses;
  }
  if (Array.isArray(recent)) {
    recent.filter((k): k is string => typeof k === "string").slice(0, LINKS_KEPT).forEach((key, i) => { uses[key] = [now - i * 60_000]; });
  }
  return uses;
}
