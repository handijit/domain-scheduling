/**
 * The hours a working calendar's week gave a day, as an SQL expression for a report's source or a
 * host's query: a JSON list of `{ "start", "end" }` (`'[]'`: closed). A day before a change of the
 * hours reads what was in force on it (`scheduling_calendar_hours`), not today's. The day's own
 * exception is not in it: `COALESCE(x.hours, …)` puts it first.
 *
 * `calendar` is the alias of a row with `scheduling_calendar`'s `id` and `hours`; `day` is an SQL
 * expression of a `YYYY-MM-DD` (it is read twice: a column, not a `?`).
 *
 * ```ts
 * `SELECT day.date, h.value FROM day JOIN scheduling_calendar c
 *   JOIN json_each(${calendarHoursOnSql("c", "day.date")}) h`;
 * ```
 */
const calendarHoursOnSql = (calendar: string, day: string): string =>
  `COALESCE(json_extract(COALESCE((SELECT past_hours.hours FROM scheduling_calendar_hours past_hours
      WHERE past_hours.calendar_id = ${calendar}.id AND past_hours.valid_to >= ${day}
        AND past_hours.deleted_at IS NULL ORDER BY past_hours.valid_to LIMIT 1), ${calendar}.hours),
    '$."' || ((CAST(strftime('%w', ${day}) AS INTEGER) + 6) % 7 + 1) || '"'), '[]')`;

export default calendarHoursOnSql;
