import { isCalendarDate } from "@handijitcom/data";
import {
  addMinutes,
  daysOf,
  freeOn,
  HOLIDAY_BEHAVIORS,
  MAX_RANGE_DAYS,
  minutesBetween,
  saturated,
  validateAvailabilityInput,
  validateAwayInput,
  validateCalendarExceptionInput,
  validateCalendarInput,
} from "@handijitcom/domain-scheduling";
import type {
  Allocation,
  Availability,
  AvailabilityInput,
  AwayInput,
  AwayResult,
  CalendarException,
  CalendarExceptionInput,
  CalendarInput,
  DayPlacement,
  FreeTime,
  HolidayBehavior,
  HolidayLoad,
  HolidayLoadInput,
  PlaceQuery,
  ResourceId,
  SchedulingApi,
  TimeRange,
  WeekHours,
  WorkingCalendar,
} from "@handijitcom/domain-scheduling";

import type { Context } from "./context";
import { toAllocation, toAvailability, toCalendar, toException } from "./rows";

/** The hours of a week as stored: each day's ranges in order, closed days left out. */
const cleanHours = (hours: WeekHours): WeekHours =>
  Object.fromEntries(
    Object.entries(hours)
      .filter(([, ranges]) => ranges.length > 0)
      .map(([day, ranges]) => [
        day,
        ranges
          .map(({ start, end }) => ({ start, end }))
          .toSorted((a, b) => (a.start < b.start ? -1 : 1)),
      ])
      .toSorted(([a], [b]) => Number(a) - Number(b))
  ) as WeekHours;

const cleanRanges = (ranges: readonly TimeRange[]): TimeRange[] =>
  ranges
    .map(({ start, end }) => ({ start, end }))
    .toSorted((a, b) => (a.start < b.start ? -1 : 1));

/** Working calendars and their days. */
const createCalendar = (ctx: Context): SchedulingApi["calendar"] => {
  const get = (id: string): WorkingCalendar =>
    ctx.found(ctx.calendarRow(id), "calendar");
  const exceptionRow = (id: string): CalendarException =>
    toException(ctx.found(ctx.stores.calendarException.get(id), "exception"));

  /**
   * Keeps the hours a change replaces, to the day before it: the days gone by stay as they were.
   * Of several changes on one day the first is kept, and none on the day the calendar was made.
   */
  const keepHours = (before: WorkingCalendar): void => {
    const today = ctx.dayAt(ctx.nowMs());
    const last = addMinutes(`${today}T00:00`, -1440).slice(0, 10);
    const kept = ctx.get(
      "SELECT 1 AS found FROM scheduling_calendar_hours WHERE calendar_id = ? AND valid_to >= ? AND deleted_at IS NULL",
      before.id,
      last
    );
    if (kept !== undefined || ctx.dayAt(Date.parse(before.createdAt)) >= today)
      return;
    ctx.stores.calendarHours.insert({
      calendar_id: before.id,
      valid_to: last,
      hours_key: `${before.id}|${last}`,
      hours: before.hours,
    });
  };

  return {
    save: (input: CalendarInput): WorkingCalendar => {
      ctx.invalid(validateCalendarInput(input, ctx.texts.fields));
      const branch = input.branch ?? null;
      const id = input.id ?? ctx.newId();
      const values = {
        name: input.name.trim(),
        branch,
        branch_key: input.forResources === true ? `#${id}` : (branch ?? ""),
        hours: cleanHours(input.hours),
        observe_holidays: input.observeHolidays ?? true,
        half_days: input.halfDays ?? "holiday",
        note: input.note ?? null,
      };
      return ctx.tx(() => {
        const taken = ctx.get<{ id: string }>(
          "SELECT id FROM scheduling_calendar WHERE branch_key = ? AND deleted_at IS NULL",
          values.branch_key
        );
        if (taken !== undefined && taken.id !== input.id)
          ctx.fail("calendarExists");
        if (input.id === undefined)
          return toCalendar(ctx.stores.calendar.insert({ id, ...values }));
        const before = get(input.id);
        const saved = toCalendar(
          ctx.stores.calendar.update(
            input.id,
            ctx.versionOf(input.version),
            values
          )
        );
        if (JSON.stringify(before.hours) !== JSON.stringify(saved.hours))
          keepHours(before);
        return saved;
      });
    },
    get,
    list: () =>
      ctx.stores.calendar
        .list({ orderBy: "branch_key, created_at, id" })
        .map(toCalendar),
    remove: (id: string, version: number): WorkingCalendar =>
      ctx.tx(() => {
        get(id);
        return toCalendar(ctx.stores.calendar.remove(id, version));
      }),

    saveException: (input: CalendarExceptionInput): CalendarException => {
      ctx.invalid(validateCalendarExceptionInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const calendar = get(input.calendarId);
        const key = `${calendar.id}|${input.date}`;
        const values = {
          calendar_id: calendar.id,
          date: input.date,
          exception_key: key,
          hours: cleanRanges(input.hours),
          name: input.name ?? null,
          half_day: input.halfDay ?? false,
          behavior: input.behavior ?? "shift",
        };
        // A day is set once: saving a day that has an exception changes that one.
        const existing = ctx.get<{ id: string; version: number }>(
          "SELECT id, version FROM scheduling_calendar_exception WHERE exception_key = ? AND deleted_at IS NULL",
          key
        );
        const target =
          input.id === undefined
            ? existing
            : { id: input.id, version: ctx.versionOf(input.version) };
        const day = toException(
          target === undefined
            ? ctx.stores.calendarException.insert(values)
            : ctx.stores.calendarException.update(
                target.id,
                target.version,
                values
              )
        );
        if (day.version !== target?.version) ctx.touch("calendar", calendar.id);
        return day;
      });
    },
    removeException: (id: string, version: number): CalendarException =>
      ctx.tx(() => {
        exceptionRow(id);
        const day = toException(
          ctx.stores.calendarException.remove(id, version)
        );
        ctx.touch("calendar", day.calendarId);
        return day;
      }),
    exceptions: (calendarId: string): CalendarException[] =>
      ctx.stores.calendarException
        .list({
          where: "calendar_id = ?",
          params: [get(calendarId).id],
          orderBy: "date, id",
        })
        .map(toException),

    days: (query) => {
      const stretch = ctx.stretchOf(query.from, query.to);
      const calendar =
        query.calendarId === undefined
          ? ctx.calendarOfBranch(query.branch ?? null)
          : get(query.calendarId);
      return daysOf(stretch.startsAt, stretch.endsAt).map((date) =>
        ctx.dayOf(calendar, date)
      );
    },

    /**
     * A year's public holidays as the calendar's days: a holiday closes (its behavior given,
     * default `shift`), an eve is a half day, or a workday when the calendar works its eves. A
     * day that already has an exception is left alone.
     */
    loadHolidays: (input: HolidayLoadInput): HolidayLoad => {
      const behavior = input.behavior ?? "shift";
      ctx.invalid({
        ...(typeof input.calendarId === "string" && input.calendarId !== ""
          ? {}
          : { calendarId: ctx.texts.fields.required }),
        ...(Number.isSafeInteger(input.year) &&
        input.year >= 1900 &&
        input.year <= 2100
          ? {}
          : { year: ctx.texts.fields.invalid }),
        ...(HOLIDAY_BEHAVIORS.includes(behavior)
          ? {}
          : { behavior: ctx.texts.fields.invalid }),
      });
      return ctx.tx(() => {
        const calendar = get(input.calendarId);
        const created: CalendarException[] = [];
        const skipped: string[] = [];
        const year = String(input.year);
        for (const date of daysOf(
          `${year}-01-01T00:00`,
          `${year}-12-31T23:59`
        )) {
          const holidays = ctx.holidaysAt(date);
          if (holidays.length === 0) continue;
          const key = `${calendar.id}|${date}`;
          if (
            ctx.get(
              "SELECT 1 AS found FROM scheduling_calendar_exception WHERE exception_key = ? AND deleted_at IS NULL",
              key
            ) !== undefined
          ) {
            skipped.push(date);
            continue;
          }
          const halfDay = holidays.every((holiday) => holiday.halfDay);
          created.push(
            toException(
              ctx.stores.calendarException.insert({
                calendar_id: calendar.id,
                date,
                exception_key: key,
                hours: [],
                name: holidays.map((holiday) => holiday.name).join(", "),
                half_day: halfDay,
                behavior:
                  halfDay && calendar.halfDays === "workday"
                    ? "work"
                    : behavior,
              })
            )
          );
        }
        if (created.length > 0) ctx.touch("calendar", calendar.id);
        return { created, skipped };
      });
    },

    /**
     * Where work that falls on a day goes (a periodic visit, a planned job): the day when it is
     * open; else by the behavior of its exception (or `fallback`, default `shift`, for a closed
     * day no exception set): left out, or on the next open day.
     */
    place: (query: PlaceQuery): DayPlacement => {
      const fallback = query.fallback ?? "shift";
      ctx.invalid({
        ...(isCalendarDate(query.date) ? {} : { date: ctx.texts.fields.date }),
        ...(HOLIDAY_BEHAVIORS.includes(fallback)
          ? {}
          : { fallback: ctx.texts.fields.invalid }),
      });
      const calendar =
        query.calendarId === undefined
          ? ctx.calendarOfBranch(query.branch ?? null)
          : get(query.calendarId);
      const day = ctx.dayOf(calendar, query.date);
      if (day.hours.length > 0)
        return { date: query.date, moved: false, behavior: null };
      const behavior: HolidayBehavior = day.behavior ?? fallback;
      if (behavior !== "skip")
        for (let ahead = 1; ahead < MAX_RANGE_DAYS; ahead += 1) {
          const date = addMinutes(`${query.date}T00:00`, ahead * 1440).slice(
            0,
            10
          );
          if (ctx.dayOf(calendar, date).hours.length > 0)
            return { date, moved: true, behavior };
        }
      return { date: null, moved: false, behavior };
    },
  };
};

/** Resources' availability: open hours, days away, and free time. */
const createAvailability = (ctx: Context): SchedulingApi["availability"] => {
  const resource = (id: string) => ctx.found(ctx.resourceRow(id), "resource");

  return {
    save: (input: AvailabilityInput): Availability => {
      ctx.invalid(validateAvailabilityInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const owner = resource(input.resourceId);
        const values = {
          resource_id: owner.id,
          weekday: input.weekday ?? null,
          date: input.date ?? null,
          starts_at: input.start ?? null,
          ends_at: input.end ?? null,
          available: input.available ?? true,
          valid_from: input.validFrom ?? null,
          valid_to: input.validTo ?? null,
          note: input.note ?? null,
        };
        const version =
          input.id === undefined ? undefined : ctx.versionOf(input.version);
        const row = toAvailability(
          input.id === undefined
            ? ctx.stores.availability.insert(values)
            : ctx.stores.availability.update(
                input.id,
                version as number,
                values
              )
        );
        if (row.version !== version) ctx.touch("resource", owner.id);
        return row;
      });
    },

    list: (query) => {
      const owner = resource(query.resourceId);
      const from = query.from ?? null;
      const to = query.to ?? null;
      if (
        (from !== null && !isCalendarDate(from)) ||
        (to !== null && !isCalendarDate(to))
      )
        ctx.invalid({ from: ctx.texts.fields.date });
      return ctx.stores.availability
        .list({
          where: "resource_id = ?",
          params: [owner.id],
          orderBy: "date, weekday, starts_at, id",
        })
        .map(toAvailability)
        .filter((row) =>
          row.date === null
            ? (to === null || row.validFrom === null || row.validFrom <= to) &&
              (from === null || row.validTo === null || row.validTo >= from)
            : (from === null || row.date >= from) &&
              (to === null || row.date <= to)
        );
    },

    remove: (id: string, version: number): Availability =>
      ctx.tx(() => {
        ctx.found(ctx.stores.availability.get(id), "availability");
        const row = toAvailability(ctx.stores.availability.remove(id, version));
        ctx.touch("resource", row.resourceId);
        return row;
      }),

    openHours: (query) => {
      const stretch = ctx.stretchOf(query.from, query.to);
      const hours = ctx.hoursReader(resource(query.resourceId));
      return daysOf(stretch.startsAt, stretch.endsAt).map((date) => ({
        date,
        hours: hours.openOn(date),
      }));
    },

    freeTimes: (query): FreeTime[] => {
      const stretch = ctx.stretchOf(query.from, query.to);
      const minMinutes = query.minMinutes ?? 1;
      return query.resourceIds.flatMap((id) => {
        const owner = resource(id);
        const hours = ctx.hoursReader(owner);
        const holdings = ctx
          .all(
            "SELECT * FROM scheduling_allocation WHERE resource_id = ? AND starts_at >= ? AND starts_at < ? AND ends_at > ?",
            owner.id,
            ctx.heldSince(stretch.startsAt),
            stretch.endsAt,
            stretch.startsAt
          )
          .map(toAllocation);
        const full = saturated(holdings, ctx.capacityOf(owner));
        return daysOf(stretch.startsAt, stretch.endsAt).flatMap((date) =>
          freeOn(date, hours.openOn(date), full)
            .map((free) => ({
              resourceId: owner.id as ResourceId,
              startsAt:
                free.startsAt > stretch.startsAt
                  ? free.startsAt
                  : stretch.startsAt,
              endsAt:
                free.endsAt < stretch.endsAt ? free.endsAt : stretch.endsAt,
            }))
            .filter(
              (free) => minutesBetween(free.startsAt, free.endsAt) >= minMinutes
            )
        );
      });
    },

    /**
     * Marks a resource away (leave, a technician who could not come): one dated row a day,
     * the whole day or the same hours, and the records it holds in that time, for the engine to
     * re-staff (yerine atama, yeniden planlama).
     */
    markAway: (input: AwayInput): AwayResult => {
      ctx.invalid(validateAwayInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const owner = resource(input.resourceId);
        const start = input.start ?? null;
        const end = start === null ? null : (input.end as string);
        const rows: Availability[] = [];
        const affected = new Map<string, Allocation>();
        for (const date of daysOf(`${input.from}T00:00`, `${input.to}T23:59`)) {
          rows.push(
            toAvailability(
              ctx.stores.availability.insert({
                resource_id: owner.id,
                weekday: null,
                date,
                starts_at: start,
                ends_at: end,
                available: false,
                valid_from: null,
                valid_to: null,
                note: input.note ?? null,
              })
            )
          );
          const from = `${date}T${start ?? "00:00"}`;
          const to =
            end === null || end === "00:00"
              ? addMinutes(`${date}T00:00`, 1440)
              : `${date}T${end}`;
          for (const holding of ctx.holdingsOf(
            owner.id,
            { startsAt: from, endsAt: to },
            { type: "", id: null }
          ))
            affected.set(
              `${holding.startsAt}|${holding.ownerType}|${holding.ownerId}`,
              holding
            );
        }
        ctx.touch("resource", owner.id);
        return {
          rows,
          affected: [...affected]
            .toSorted(([a], [b]) => Number(a > b) - Number(a < b))
            .map(([, holding]) => holding),
        };
      });
    },
  };
};

export { createAvailability, createCalendar };
