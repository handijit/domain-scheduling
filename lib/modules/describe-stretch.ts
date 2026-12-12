import { DAY_NAMES } from "@handijitcom/date";
import { formatDateTr } from "@handijitcom/tr";

import { weekdayOf } from "../helpers/wall-time.helper";

/**
 * "Salı 18:00–19:30 (17.11.2026)": the weekday, the hours and the day of a stretch. The day is
 * written by `@handijitcom/tr` from its UTC midnight, which is the same day in Türkiye time.
 */
const describeStretch = (startsAt: string, endsAt: string): string => {
  const date = startsAt.slice(0, 10);
  return `${DAY_NAMES[weekdayOf(date) - 1] as string} ${startsAt.slice(11)}–${endsAt.slice(11)} (${formatDateTr(Date.parse(`${date}T00:00:00Z`))})`;
};

export default describeStretch;
