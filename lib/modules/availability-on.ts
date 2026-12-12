import { rangeOf, spanOf, subtract, WHOLE_DAY } from "../helpers/span.helper";
import type { Span } from "../helpers/span.helper";
import { weekdayOf } from "../helpers/wall-time.helper";
import type { TimeRange } from "../types/model";

/** A row of a resource's availability, as the rule reads it. */
type AvailabilityRule = {
  weekday: number | null;
  date: string | null;
  start: string | null;
  end: string | null;
  available: boolean;
  validFrom: string | null;
  validTo: string | null;
};

/**
 * A resource's hours on a day from its availability rows: its weekly rows in force and its dated
 * open rows, less its dated closed rows (a closed row without hours takes the whole day). A
 * resource with no open row at all is open all day (less its closed rows).
 */
const availabilityOn = (
  rows: readonly AvailabilityRule[],
  date: string
): TimeRange[] => {
  const weekday = weekdayOf(date);
  const open = rows.filter((row) => row.available);
  const base: Span[] =
    open.length === 0
      ? [WHOLE_DAY]
      : open
          .filter((row) =>
            row.date === null
              ? row.weekday === weekday &&
                (row.validFrom === null || row.validFrom <= date) &&
                (row.validTo === null || row.validTo >= date)
              : row.date === date
          )
          .map((row) =>
            spanOf({ start: row.start as string, end: row.end as string })
          );
  const closed = rows
    .filter((row) => !row.available && row.date === date)
    .map((row): Span =>
      row.start === null
        ? WHOLE_DAY
        : spanOf({ start: row.start, end: row.end as string })
    );
  return subtract(base, closed).map(rangeOf);
};

export type { AvailabilityRule };
export default availabilityOn;
