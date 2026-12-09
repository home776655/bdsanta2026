const recentBuckets = new Map<string, string[]>();

export function pickWithoutRecentRepeat<T extends { id: string }>(
  items: T[],
  bucketKey: string,
  windowRatio = 0.5,
): T | null {
  if (items.length === 0) {
    return null;
  }
  if (items.length === 1) {
    recentBuckets.set(bucketKey, [items[0].id]);
    return items[0];
  }

  const clampedRatio = Math.max(0, Math.min(1, windowRatio));
  const maxWindow = Math.max(
    1,
    Math.min(items.length - 1, Math.floor(items.length * clampedRatio)),
  );

  const history = recentBuckets.get(bucketKey) ?? [];
  const activeHistory = history.slice(-maxWindow);
  const recentSet = new Set(activeHistory);

  let candidates = items.filter((item) => !recentSet.has(item.id));
  if (candidates.length === 0) {
    const lastId = activeHistory[activeHistory.length - 1];
    candidates = items.filter((item) => item.id !== lastId);
    if (candidates.length === 0) {
      candidates = items;
    }
  }

  const index = Math.floor(Math.random() * candidates.length);
  const chosen = candidates[index];

  const nextHistory = [...activeHistory, chosen.id].slice(-maxWindow);
  recentBuckets.set(bucketKey, nextHistory);

  return chosen;
}

export function clearRepeatHistory(bucketKey: string): void {
  recentBuckets.delete(bucketKey);
}
