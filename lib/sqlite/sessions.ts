import { isCalendarDate } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import {
  addMinutes,
  isSchedulingError,
  MAX_SERIES_OCCURRENCES,
  SCHEDULING_EVENTS,
  SCHEDULING_RECORD_TYPES,
  SESSION_KINDS,
  validateSeriesInput,
  validateSessionInput,
} from "@handijitcom/domain-scheduling";
import type {
  Allocation,
  Conflict,
  SchedulingApi,
  Series,
  SeriesInput,
  SeriesOccurrence,
  SeriesResult,
  Session,
  SessionFieldsInput,
  SessionId,
  SessionInput,
  SessionQuery,
  WriteOptions,
} from "@handijitcom/domain-scheduling";
import { isRecurrenceError } from "@handijitcom/recurrence";
import type { CalendarRule, Occurrence } from "@handijitcom/recurrence";
import { HOLIDAY_COVERAGE } from "@handijitcom/tr-codes";

import { HOLDS_RESOURCE, whereOf } from "./bookings";
import { allocationsOf } from "./context";
import type { CheckSubject, Context, HeldResource, Holdings } from "./context";
import { toSeries, toSession } from "./rows";

const SESSION = SCHEDULING_RECORD_TYPES.session;

/** The columns a session and its series share, from an input. */
const fieldValues = (
  input: SessionFieldsInput,
  held: readonly HeldResource[]
) => ({
  kind: input.kind,
  title: input.title ?? null,
  group_type: input.groupType ?? null,
  group_id: input.groupId ?? null,
  group_name: input.groupName ?? null,
  duration_min: input.durationMin,
  capacity: input.capacity ?? null,
  branch: input.branch ?? null,
  resources: held.map(({ use }) => use),
  cancel_window_min: input.cancelWindowMin ?? null,
  note: input.note ?? null,
});

/** A session or a series as the sector constraints see it. */
const subjectOf = (
  input: SessionFieldsInput,
  record: "session" | "series",
  id: string | null
): CheckSubject => ({
  record,
  id,
  kind: input.kind,
  branch: input.branch ?? null,
  groupType: input.groupType ?? null,
  groupId: input.groupId ?? null,
  capacity: input.capacity ?? null,
});

/** What a session holds on the board. */
const holdingsOf = (session: Session): Holdings | null =>
  session.status === "cancelled"
    ? null
    : {
        resources: session.resources,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        branch: session.branch,
        title: session.title,
        groupName: session.groupName,
        status: session.status,
      };

/** Sessions and their recurring series. */
const createSessions = (ctx: Context): SchedulingApi["sessions"] => {
  const row = (id: string): Row =>
    ctx.found(ctx.stores.session.get(id), "session");
  const get = (id: string): Session => toSession(row(id));
  const getSeries = (id: string): Series =>
    toSeries(ctx.found(ctx.stores.series.get(id), "series"));
  /** The input's own checks, and its kind among those taken once a program named its kinds. */
  const validate = (
    input: SessionFieldsInput,
    fields: ReturnType<typeof validateSessionInput>
  ): void => {
    const kinds = ctx.sessionKinds();
    ctx.invalid({
      ...(kinds === null || kinds.has(input.kind)
        ? {}
        : { kind: ctx.texts.fields.unknownSessionKind }),
      ...fields,
    });
  };
  const hasAttendance = (id: string): boolean =>
    ctx.get(
      "SELECT 1 AS found FROM scheduling_attendance WHERE session_id = ? AND deleted_at IS NULL LIMIT 1",
      id
    ) !== undefined;

  const contactsOf = (id: string): string[] =>
    ctx
      .all<{ contact_id: string }>(
        "SELECT contact_id FROM scheduling_attendance WHERE session_id = ? AND deleted_at IS NULL ORDER BY created_at, id",
        id
      )
      .map((each) => each.contact_id);

  const conflictsOf = (
    input: SessionInput,
    id: string | null,
    held: readonly HeldResource[]
  ): Conflict[] =>
    ctx.check({
      ownerType: SESSION,
      ownerId: id,
      stretch: {
        startsAt: input.startsAt,
        endsAt: addMinutes(input.startsAt, input.durationMin),
      },
      held,
      subject: subjectOf(input, "session", id),
    });

  /** The occurrences of a series' rule in a stretch of days, in the company's time zone. */
  const occurrencesOf = (
    rule: CalendarRule,
    from: string,
    to: string
  ): Occurrence[] => {
    try {
      const found = ctx.recurrence.occurrencesBetween(rule, from, to, {
        limit: MAX_SERIES_OCCURRENCES + 1,
        timeZone: ctx.timeZone(),
      });
      if (found.length > MAX_SERIES_OCCURRENCES)
        ctx.fail("tooManyOccurrences", { max: MAX_SERIES_OCCURRENCES });
      return found;
    } catch (error) {
      if (isSchedulingError(error) || !isRecurrenceError(error)) throw error;
      // The rules read `@handijitcom/tr-codes`' holiday calendar, whatever the service's port is.
      return ctx.fail("outsideHolidayCalendar", {
        date: `${from}–${to}`,
        from: ctx.dayTr(HOLIDAY_COVERAGE.from),
        to: ctx.dayTr(HOLIDAY_COVERAGE.to),
      });
    }
  };

  /** A series' last day: given, else its rule's end date, else its last occurrence's day. */
  const untilOf = (input: SeriesInput, rule: CalendarRule): string => {
    if (input.until !== undefined && input.until !== null) return input.until;
    const end = rule.end as { until?: string } | undefined;
    if (end?.until !== undefined) return end.until;
    return (
      // A counted rule that passed `checkRule` happens at least once.
      (occurrencesOf(rule, rule.start, "9998-12-31").at(-1) as Occurrence).date
    );
  };

  /** A series' sessions to write: one per occurrence, keyed `<series id>:<occurrence key>`. */
  const planSeries = (
    input: SeriesInput,
    seriesId: string,
    from: string,
    to: string
  ) => {
    const rule = input.rule as unknown as CalendarRule;
    const existing = new Map(
      ctx
        .all(
          "SELECT * FROM scheduling_session WHERE series_id = ? AND deleted_at IS NULL",
          seriesId
        )
        .map((each) => [each.occurrence_key as string, toSession(each)])
    );
    const kept = new Set<string>();
    const isKept = (session: Session): boolean =>
      session.detached ||
      session.status !== "planned" ||
      hasAttendance(session.id);
    const occurrences = occurrencesOf(rule, from, to).map((occurrence) => {
      const key = `${seriesId}:${occurrence.key}`;
      const startsAt = `${occurrence.date}T${occurrence.time as string}`;
      const session = existing.get(key) ?? null;
      existing.delete(key);
      if (session !== null && isKept(session)) kept.add(session.id);
      return { key, startsAt, session };
    });
    // Sessions whose occurrences left the rule (or its days) go, unless something stands on them.
    const leaving = [...existing.values()];
    for (const session of leaving) if (isKept(session)) kept.add(session.id);
    const writing = occurrences.filter(
      (each) => each.session === null || !kept.has(each.session.id)
    );
    const replacing = new Set<string>([
      ...writing.flatMap((each) =>
        each.session === null ? [] : [each.session.id]
      ),
      ...leaving
        .filter((session) => !kept.has(session.id))
        .map((session) => session.id),
    ]);
    return { occurrences, writing, leaving, kept, replacing };
  };

  /** The conflicts of every occurrence a series writes, each checked beside the ones before it. */
  const checkSeries = (
    input: SeriesInput,
    held: readonly HeldResource[],
    plan: ReturnType<typeof planSeries>,
    seriesId: string | null
  ): Map<string, Conflict[]> => {
    const pending: Allocation[] = [];
    const conflicts = new Map<string, Conflict[]>();
    for (const occurrence of plan.writing) {
      const stretch = {
        startsAt: occurrence.startsAt,
        endsAt: addMinutes(occurrence.startsAt, input.durationMin),
      };
      conflicts.set(
        occurrence.key,
        ctx.check({
          ownerType: SESSION,
          ownerId: occurrence.session?.id ?? null,
          stretch,
          held,
          pending,
          replacing: plan.replacing,
          subject: subjectOf(input, "series", seriesId),
        })
      );
      pending.push(
        ...allocationsOf(SESSION, occurrence.key, {
          resources: held.map(({ use }) => use),
          ...stretch,
          branch: input.branch ?? null,
          title: input.title ?? null,
          groupName: input.groupName ?? null,
          status: "planned",
        })
      );
    }
    return conflicts;
  };

  const write = (
    previous: Session | null,
    id: string,
    values: Readonly<Record<string, unknown>>,
    version: number
  ): Session => {
    const session = toSession(
      previous === null
        ? ctx.stores.session.insert({ id, ...values })
        : ctx.stores.session.update(id, version, values)
    );
    ctx.writeHoldings(SESSION, session.id, holdingsOf(session));
    return session;
  };

  return {
    save: (input: SessionInput, options?: WriteOptions): Session => {
      validate(input, validateSessionInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const previous = input.id === undefined ? null : get(input.id);
        if (previous?.status === "cancelled")
          ctx.fail("sessionCancelled", {}, {}, { status: "cancelled" });
        const id = previous?.id ?? ctx.newId();
        const held = ctx.holdResources(input.resources);
        const conflicts = conflictsOf(input, id, held);
        const reason = ctx.settle(conflicts, options);
        const values = {
          ...fieldValues(input, held),
          starts_at: input.startsAt,
          // A series' session changed by hand stays as it is when the series changes.
          detached: previous !== null && previous.seriesId !== null,
          override_reason: reason,
        };
        ctx.guard({
          record: "session",
          op: previous === null ? "insert" : "update",
          value: { ...input, id },
          previous,
          session: previous,
        });
        const session = write(
          previous,
          id,
          values,
          previous === null ? 1 : ctx.versionOf(input.version)
        );
        if (
          previous !== null &&
          previous.seriesId !== null &&
          session.version !== previous.version
        )
          ctx.touch("series", previous.seriesId);
        ctx.journalOverride("scheduling_session", id, conflicts, reason);
        return session;
      });
    },

    get,

    list: (query: SessionQuery = {}): Session[] => {
      const where = whereOf();
      if (query.from !== undefined || query.to !== undefined) {
        const stretch = ctx.stretchOf(query.from, query.to);
        // A session starts before the stretch ends; one that starts earlier may still run into it.
        where.add(
          "starts_at < ? AND starts_at >= ?",
          stretch.endsAt,
          addMinutes(stretch.startsAt, -10_080)
        );
      }
      if (query.resourceId !== undefined)
        where.add(HOLDS_RESOURCE, query.resourceId);
      if (query.groupType !== undefined)
        where.add("group_type = ?", query.groupType);
      if (query.groupId !== undefined) where.add("group_id = ?", query.groupId);
      if (query.seriesId !== undefined)
        where.add("series_id = ?", query.seriesId);
      if (query.kind !== undefined) where.add("kind = ?", query.kind);
      if (query.status !== undefined) where.add("status = ?", query.status);
      if (query.branch !== undefined) where.add("branch IS ?", query.branch);
      const sessions = ctx.stores.session
        .list({ ...where.build(), orderBy: "starts_at, id" })
        .map(toSession);
      if (query.from === undefined && query.to === undefined) return sessions;
      const stretch = ctx.stretchOf(query.from, query.to);
      return sessions.filter((session) => session.endsAt > stretch.startsAt);
    },

    cancel: (id: string, reason: string): Session => {
      if (typeof reason !== "string" || reason.trim() === "")
        ctx.invalid({ reason: ctx.texts.fields.reasonRequired });
      return ctx.tx(() => {
        const previous = get(id);
        if (previous.status === "cancelled")
          ctx.fail("sessionCancelled", {}, {}, { status: "cancelled" });
        ctx.guard({
          record: "session",
          op: "cancel",
          value: previous,
          previous,
          session: previous,
        });
        const session = write(
          previous,
          id,
          {
            status: "cancelled",
            cancel_reason: reason.trim(),
            cancelled_at: ctx.data.now(),
          },
          previous.version
        );
        if (session.seriesId !== null) ctx.touch("series", session.seriesId);
        ctx.emit({
          type: SCHEDULING_EVENTS.sessionCancelled,
          sessionId: id,
          reason: reason.trim(),
          contactIds: contactsOf(id),
        });
        return session;
      });
    },

    reopen: (id: string, version: number, options?: WriteOptions): Session =>
      ctx.tx(() => {
        const previous = get(id);
        if (previous.status !== "cancelled")
          ctx.fail("notCancelled", {}, {}, { status: previous.status });
        const conflicts = conflictsOf(
          previous,
          id,
          ctx.holdResources(previous.resources)
        );
        const reason = ctx.settle(conflicts, options);
        ctx.guard({
          record: "session",
          op: "reopen",
          value: previous,
          previous,
          session: previous,
        });
        const session = write(
          previous,
          id,
          {
            // A closed roll call stands: the session is as it was before the cancellation.
            status: previous.attendanceClosedAt === null ? "planned" : "done",
            cancel_reason: null,
            cancelled_at: null,
            override_reason: reason,
          },
          ctx.versionOf(version)
        );
        if (session.seriesId !== null) ctx.touch("series", session.seriesId);
        ctx.journalOverride("scheduling_session", id, conflicts, reason);
        ctx.emit({
          type: SCHEDULING_EVENTS.sessionReopened,
          sessionId: id,
          contactIds: contactsOf(id),
        });
        return session;
      }),

    remove: (id: string, version: number): Session =>
      ctx.tx(() => {
        const previous = get(id);
        if (hasAttendance(id)) ctx.fail("hasAttendance");
        ctx.guard({
          record: "session",
          op: "delete",
          value: previous,
          previous,
          session: previous,
        });
        const session = toSession(ctx.stores.session.remove(id, version));
        ctx.writeHoldings(SESSION, id, null);
        if (session.seriesId !== null) ctx.touch("series", session.seriesId);
        return session;
      }),

    check: (input: SessionInput): Conflict[] => {
      validate(input, validateSessionInput(input, ctx.texts.fields));
      return conflictsOf(
        input,
        input.id ?? null,
        ctx.holdResources(input.resources)
      );
    },

    previewSeries: (input: SeriesInput, range = {}): SeriesOccurrence[] => {
      validate(input, validateSeriesInput(input, ctx.texts.fields));
      const rule = input.rule as unknown as CalendarRule;
      const seriesId = input.id ?? "preview";
      const from = range.from ?? rule.start;
      const to = range.to ?? untilOf(input, rule);
      if (!isCalendarDate(from)) ctx.invalid({ from: ctx.texts.fields.date });
      if (!isCalendarDate(to) || to < from)
        ctx.invalid({ to: ctx.texts.fields.date });
      const held = ctx.holdResources(input.resources);
      const plan = planSeries(input, seriesId, from, to);
      const conflicts = checkSeries(input, held, plan, input.id ?? null);
      return plan.occurrences.map((occurrence) => ({
        key: occurrence.key,
        startsAt: occurrence.startsAt,
        endsAt: addMinutes(occurrence.startsAt, input.durationMin),
        sessionId: (occurrence.session?.id ?? null) as SessionId | null,
        conflicts: conflicts.get(occurrence.key) ?? [],
      }));
    },

    saveSeries: (input: SeriesInput, options?: WriteOptions): SeriesResult => {
      validate(input, validateSeriesInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const previous = input.id === undefined ? null : getSeries(input.id);
        const id = previous?.id ?? ctx.newId();
        const rule = input.rule as unknown as CalendarRule;
        const until = untilOf(input, rule);
        const held = ctx.holdResources(input.resources);
        const plan = planSeries(input, id, rule.start, until);
        const conflicts = [
          ...checkSeries(input, held, plan, id).values(),
        ].flat();
        const reason = ctx.settle(conflicts, options);
        ctx.guard({
          record: "series",
          op: previous === null ? "insert" : "update",
          value: { ...input, id, until },
          previous,
          session: null,
        });
        const fields = fieldValues(input, held);
        const seriesValues = {
          ...fields,
          rule: input.rule,
          until_date: until,
          override_reason: reason,
        };
        let series = toSeries(
          previous === null
            ? ctx.stores.series.insert({ id, ...seriesValues })
            : ctx.stores.series.update(
                id,
                ctx.versionOf(input.version),
                seriesValues
              )
        );
        const created: Session[] = [];
        const updated: Session[] = [];
        for (const occurrence of plan.writing) {
          const values = {
            ...fields,
            series_id: id,
            occurrence_key: occurrence.key,
            starts_at: occurrence.startsAt,
            detached: false,
            override_reason: reason,
          };
          const sessionId = occurrence.session?.id ?? ctx.newId();
          ctx.guard({
            record: "session",
            op: occurrence.session === null ? "insert" : "update",
            value: { ...values, id: sessionId },
            previous: occurrence.session,
            session: occurrence.session,
          });
          const session = write(
            occurrence.session,
            sessionId,
            values,
            occurrence.session?.version ?? 0
          );
          if (occurrence.session === null) created.push(session);
          else if (session.version !== occurrence.session.version)
            updated.push(session);
        }
        const removed: SessionId[] = [];
        for (const session of plan.leaving.filter(
          (each) => !plan.kept.has(each.id)
        )) {
          ctx.guard({
            record: "session",
            op: "delete",
            value: session,
            previous: session,
            session,
          });
          ctx.stores.session.remove(session.id, session.version);
          ctx.writeHoldings(SESSION, session.id, null);
          removed.push(session.id);
        }
        // The sessions are the series' parts: a save that changed only them moves its version.
        if (
          series.version === previous?.version &&
          created.length + updated.length + removed.length > 0
        ) {
          ctx.touch("series", id);
          series = getSeries(id);
        }
        ctx.journalOverride("scheduling_series", id, conflicts, reason);
        return {
          series,
          created,
          updated,
          removed,
          kept: [...plan.kept] as SessionId[],
        };
      });
    },

    getSeries,
    listSeries: (): Series[] =>
      ctx.stores.series.list({ orderBy: "created_at, id" }).map(toSeries),

    registerKinds: ctx.registerKinds,
    kinds: (): string[] => [...(ctx.sessionKinds() ?? SESSION_KINDS)],
  };
};

export { createSessions, holdingsOf as sessionHoldings };
