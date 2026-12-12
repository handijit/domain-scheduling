import {
  EVE_FROM,
  intersect,
  rangeOf,
  spanOf,
  union,
  WHOLE_DAY,
} from "../helpers/span.helper";
import type { Span } from "../helpers/span.helper";
import { weekdayOf } from "../helpers/wall-time.helper";
import type {
  CalendarDay,
  HalfDayRule,
  HolidayBehavior,
  HolidayInfo,
  TimeRange,
  WeekHours,
} from "../types/model";

/** What a calendar's day is read from. */
type CalendarDayInput = {
  date: string;
  /** The calendar, or null when the company keeps none (open all day). */
  calendar: {
    id: string;
    hours: WeekHours;
    observeHolidays: boolean;
    halfDays: HalfDayRule;
  } | null;
  /** The exception of the day, if the calendar has one (half day and behavior default off). */
  exception: {
    hours: readonly TimeRange[];
    name: string | null;
    halfDay?: boolean;
    behavior?: HolidayBehavior;
  } | null;
  /** The public holidays of the day (`@handijitcom/tr-codes`). */
  holidays: readonly HolidayInfo[];
};

/**
 * The open hours of a day on a working calendar: an exception sets the day; otherwise the
 * weekday's hours, closed on a public holiday the calendar observes and, when it treats eves as
 * holidays, from 13:00 on an eve. No calendar: open all day.
 */
const calendarDay = ({
  date,
  calendar,
  exception,
  holidays,
}: CalendarDayInput): CalendarDay => {
  const base = {
    date,
    holidays: [...holidays],
    exception: exception === null ? null : (exception.name ?? ""),
    behavior: exception === null ? null : (exception.behavior ?? "shift"),
    calendarId: calendar?.id ?? null,
  };
  if (calendar === null)
    return { ...base, hours: [rangeOf(WHOLE_DAY)] } as CalendarDay;
  const weekday = String(weekdayOf(date)) as keyof WeekHours;
  let spans: Span[] = union((calendar.hours[weekday] ?? []).map(spanOf));
  // An exception's hours set the day; without hours it is worked as usual, open until 13:00
  // (a half day) or closed.
  if (exception !== null) {
    if (exception.hours.length > 0) spans = union(exception.hours.map(spanOf));
    else if (base.behavior !== "work")
      spans =
        exception.halfDay === true ? intersect(spans, [[0, EVE_FROM]]) : [];
  } else if (calendar.observeHolidays) {
    if (holidays.some((holiday) => !holiday.halfDay)) spans = [];
    else if (calendar.halfDays === "holiday" && holidays.length > 0)
      spans = intersect(spans, [[0, EVE_FROM]]);
  }
  return { ...base, hours: spans.map(rangeOf) } as CalendarDay;
};

export type { CalendarDayInput };
export default calendarDay;
