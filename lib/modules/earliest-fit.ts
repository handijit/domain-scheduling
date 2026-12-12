import type { Holding } from "../types/model";
import addMinutes from "./add-minutes";
import peakUsage from "./peak-usage";

/**
 * The earliest wall time at or after `from` when `need` units stay free for `durationMin`
 * minutes beside the holdings, among `from` and the ends of the holdings (a resource comes free
 * when a holding ends). Null when no such time is found (a holding that never ends).
 */
const earliestFit = (
  holdings: readonly Holding[],
  capacity: number,
  need: number,
  from: string,
  durationMin: number
): string | null => {
  const candidates = [
    from,
    ...holdings.map((holding) => holding.endsAt).filter((end) => end > from),
  ].toSorted();
  for (const at of candidates) {
    const stretch = {
      startsAt: at,
      endsAt: addMinutes(at, Math.max(durationMin, 1)),
    };
    if (peakUsage(holdings, stretch) + need <= capacity) return at;
  }
  return null;
};

export default earliestFit;
