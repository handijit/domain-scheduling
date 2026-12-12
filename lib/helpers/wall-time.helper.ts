import { addDays, getIsoWeekday } from "@handijitcom/date";

// Local wall-clock times (`YYYY-MM-DDTHH:MM`, data contract §5) as the module reads them. A wall
// time is never turned into UTC to be stored or compared: two wall times compare as text, and a
// day boundary is crossed with `@handijitcom/date`'s `addDays` (no daylight saving change can make
// a wall-clock minute longer).

/** The minutes of a day. */
const MINUTES_PER_DAY = 1440;

/** The minutes of a time of day `HH:MM` after midnight. */
const minutesOf = (time: string): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** A time of day `HH:MM` from minutes after midnight (0 to 1439). */
const timeOf = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The end of a range in minutes: `00:00` after a start is midnight, the end of the day. */
const endMinutesOf = (end: string): number =>
  end === "00:00" ? MINUTES_PER_DAY : minutesOf(end);

/** A time of day for an end in minutes: midnight is written `00:00`. */
const endTimeOf = (minutes: number): string =>
  minutes === MINUTES_PER_DAY ? "00:00" : timeOf(minutes);

/** The wall time of a day at minutes after its midnight (1440 is the next day's 00:00). */
const wallAt = (date: string, minutes: number): string =>
  minutes === MINUTES_PER_DAY
    ? `${addDays(date, 1)}T00:00`
    : `${date}T${timeOf(minutes)}`;

/** The ISO weekday of a day: 1 Monday … 7 Sunday. */
const weekdayOf = (date: string): number => getIsoWeekday(date);

export {
  endMinutesOf,
  endTimeOf,
  MINUTES_PER_DAY,
  minutesOf,
  timeOf,
  wallAt,
  weekdayOf,
};
