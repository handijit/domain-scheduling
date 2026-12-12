import type { Holding, Stretch } from "../types/model";

/** The most units in use at once within a stretch, of holdings that may reach outside it. */
const peakUsage = (holdings: readonly Holding[], within: Stretch): number => {
  const points: { at: string; change: number }[] = [];
  for (const holding of holdings) {
    const startsAt =
      holding.startsAt > within.startsAt ? holding.startsAt : within.startsAt;
    const endsAt =
      holding.endsAt < within.endsAt ? holding.endsAt : within.endsAt;
    if (startsAt >= endsAt) continue;
    points.push(
      { at: startsAt, change: holding.quantity },
      { at: endsAt, change: -holding.quantity }
    );
  }
  // At one time, ends come before starts: a holding that ends at 10:00 frees its units for one
  // that starts at 10:00.
  points.sort((a, b) =>
    a.at === b.at ? a.change - b.change : a.at < b.at ? -1 : 1
  );
  let used = 0;
  let peak = 0;
  for (const point of points) {
    used += point.change;
    peak = Math.max(peak, used);
  }
  return peak;
};

export default peakUsage;
