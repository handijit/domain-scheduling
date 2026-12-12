import type { Stretch } from "../types/model";

/** Whether two stretches `[start, end)` of wall time meet. */
const overlaps = (a: Stretch, b: Stretch): boolean =>
  a.startsAt < b.endsAt && b.startsAt < a.endsAt;

export default overlaps;
