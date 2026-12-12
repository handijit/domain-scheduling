import type { Holding, Stretch } from "../types/model";

/**
 * The stretches in which holdings use at least `capacity` units at once: when a resource has no
 * room left (for a unit resource, wherever it is held).
 */
const saturated = (
  holdings: readonly Holding[],
  capacity: number
): Stretch[] => {
  const points = holdings
    .flatMap((holding) => [
      { at: holding.startsAt, change: holding.quantity },
      { at: holding.endsAt, change: -holding.quantity },
    ])
    .toSorted((a, b) =>
      a.at === b.at ? a.change - b.change : a.at < b.at ? -1 : 1
    );
  const full: Stretch[] = [];
  let used = 0;
  let from: string | null = null;
  for (const point of points) {
    used += point.change;
    if (from === null && used >= capacity) from = point.at;
    else if (from !== null && used < capacity) {
      const last = full.at(-1);
      if (last !== undefined && last.endsAt === from) last.endsAt = point.at;
      else full.push({ startsAt: from, endsAt: point.at });
      from = null;
    }
  }
  return full;
};

export default saturated;
