import { isCalendarDate } from "@handijitcom/data";
import { isTimeOfDay } from "@handijitcom/date";

/** Whether a value is a wall time `YYYY-MM-DDTHH:MM` on a day the calendar has. */
const isWallTime = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length === 16 &&
  value[10] === "T" &&
  isCalendarDate(value.slice(0, 10)) &&
  isTimeOfDay(value.slice(11));

export default isWallTime;
