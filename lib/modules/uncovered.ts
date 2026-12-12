import { partsOf, spanOf, subtract } from "../helpers/span.helper";
import { wallAt } from "../helpers/wall-time.helper";
import type { Stretch, TimeRange } from "../types/model";

/**
 * The first part of a stretch its open hours leave out (`hoursOn` gives a day's), or null when
 * the hours cover it all.
 */
const uncovered = (
  stretch: Stretch,
  hoursOn: (date: string) => readonly TimeRange[]
): Stretch | null => {
  for (const { date, span } of partsOf(stretch)) {
    const [gap] = subtract([span], hoursOn(date).map(spanOf));
    if (gap !== undefined)
      return { startsAt: wallAt(date, gap[0]), endsAt: wallAt(date, gap[1]) };
  }
  return null;
};

export default uncovered;
