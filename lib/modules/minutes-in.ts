import { spanOf, union } from "../helpers/span.helper";
import type { TimeRange } from "../types/model";

/** The minutes of a set of ranges of a day (where they overlap, counted once). */
const minutesIn = (hours: readonly TimeRange[]): number =>
  union(hours.map(spanOf)).reduce((sum, [start, end]) => sum + end - start, 0);

export default minutesIn;
