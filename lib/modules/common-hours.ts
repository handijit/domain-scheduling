import { intersect, rangeOf, spanOf } from "../helpers/span.helper";
import type { TimeRange } from "../types/model";

/** The hours two sets of ranges of a day have in common (a calendar and an availability). */
const commonHours = (
  a: readonly TimeRange[],
  b: readonly TimeRange[]
): TimeRange[] => intersect(a.map(spanOf), b.map(spanOf)).map(rangeOf);

export default commonHours;
