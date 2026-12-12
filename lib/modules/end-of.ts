import { isCalendarDate } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";

import isWallTime from "./is-wall-time";

/** A day or a wall time as the end of a stretch: a day runs to the next day's 00:00. */
const endOf = (value: unknown): string | null =>
  isCalendarDate(value)
    ? `${addDays(value, 1)}T00:00`
    : isWallTime(value)
      ? value
      : null;

export default endOf;
