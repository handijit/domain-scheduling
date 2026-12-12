import { isCalendarDate } from "@handijitcom/data";

import isWallTime from "./is-wall-time";

/** A day or a wall time as the start of a stretch: a day is its 00:00. Null when it is neither. */
const startOf = (value: unknown): string | null =>
  isCalendarDate(value) ? `${value}T00:00` : isWallTime(value) ? value : null;

export default startOf;
