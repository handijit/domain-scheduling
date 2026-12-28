import type { Row } from "@handijitcom/data";
import {
  ATTENDANCE_SOURCES,
  ATTENDANCE_STATUSES,
  cancelledOnTime,
  DEFAULT_STATUS_RULES,
  MARK_STATUSES,
  offerExpiry,
  SCHEDULING_EVENTS,
  SEAT_STATUSES,
  validateStatusRuleInput,
} from "@handijitcom/domain-scheduling";
import type {
  Attendance,
  AttendanceSource,
  AttendanceStatus,
  CloseResult,
  FreeSlot,
  MarkOptions,
  MarkStatus,
  OfferSweep,
  SchedulingApi,
  Session,
  SlotFilter,
  StatusRule,
  StatusRuleId,
  StatusRuleInput,
  UnmarkInput,
} from "@handijitcom/domain-scheduling";

import { whereOf } from "./bookings";
import type { Context } from "./context";
import { toAttendance, toSession } from "./rows";
import { sessionHoldings } from "./sessions";

/** The statuses a roll call gives. */
const MARKS: readonly AttendanceStatus[] = MARK_STATUSES;
const SEATS: readonly AttendanceStatus[] = SEAT_STATUSES;
/** The statuses a participant cancels from: a seat, an offer, a place on the waiting list. */
const CANCELLABLE: readonly AttendanceStatus[] = [
  "enrolled",
  "offered",
  "waiting",
];
/** The statuses after which a participant may enrol again. */
const GONE: readonly AttendanceStatus[] = [
  "cancelled_on_time",
  "cancelled_late",
  "offer_expired",
];

/** A status rule from its row, or the default when the company keeps none. */
const toRule = (status: AttendanceStatus, row: Row | undefined): StatusRule =>
  row === undefined
    ? {
        status,
        ...DEFAULT_STATUS_RULES[status],
        stored: false,
        id: null,
        version: null,
      }
    : {
        status,
        deducts: row.deducts === 1,
        countsAbsence: row.counts_absence === 1,
        notifies: row.notifies === 1,
        grantsMakeup: row.grants_makeup === 1,
        countsForPay: row.counts_for_pay === 1,
        notifyDelayMin: row.notify_delay_min as number,
        stored: true,
        id: row.id as StatusRuleId,
        version: row.version as number,
      };

/** Attendance, the waiting list, the status rules and the seats left. */
const createAttendance = (
  ctx: Context
): Pick<SchedulingApi, "attendance" | "statusRules" | "freeSlots"> => {
  const ruleRow = (status: AttendanceStatus): Row | undefined =>
    ctx.get(
      "SELECT * FROM scheduling_status_rule WHERE status = ? AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1",
      status
    );
  const ruleOf = (status: AttendanceStatus): StatusRule =>
    toRule(status, ruleRow(status));

  const session = (id: string): Session =>
    toSession(ctx.found(ctx.stores.session.get(id), "session"));
  const open = (id: string): Session => {
    const found = session(id);
    if (found.status === "cancelled")
      ctx.fail("sessionCancelled", {}, {}, { status: "cancelled" });
    return found;
  };
  const rowsOf = (sessionId: string): Attendance[] =>
    ctx.stores.attendance
      .list({
        where: "session_id = ?",
        params: [sessionId],
        orderBy: "waitlist_no IS NOT NULL, waitlist_no, created_at, id",
      })
      .map(toAttendance);
  const rowOf = (
    sessionId: string,
    contactId: string
  ): Attendance | undefined => {
    const row = ctx.get(
      "SELECT * FROM scheduling_attendance WHERE attendance_key = ? AND deleted_at IS NULL",
      `${sessionId}|${contactId}`
    );
    return row === undefined ? undefined : toAttendance(row);
  };
  const seatsTaken = (target: Session, rows: readonly Attendance[]): number =>
    ctx.options.seats?.(target, rows) ??
    rows.filter((row) => SEATS.includes(row.status)).length;

  const checkContact = (contactId: unknown): void => {
    if (
      typeof contactId !== "string" ||
      contactId.trim() === "" ||
      contactId.length > 100
    )
      ctx.invalid({ contactId: ctx.texts.fields.required });
  };

  /**
   * Runs a write of participants, then moves the `version` of each session whose participants
   * it changed (they are the session's parts), once.
   */
  const withParts = <T>(work: (changed: Set<string>) => T): T => {
    const changed = new Set<string>();
    const result = work(changed);
    for (const sessionId of changed) ctx.touch("session", sessionId);
    return result;
  };

  /** Writes a participant's row: a new one, or a change of the one there. */
  const put = (
    changed: Set<string>,
    target: Session,
    contactId: string,
    previous: Attendance | undefined,
    patch: Readonly<Record<string, unknown>>,
    op: "insert" | "update"
  ): Attendance => {
    ctx.guard({
      record: "attendance",
      op,
      value: { ...previous, ...patch, sessionId: target.id, contactId },
      previous: previous ?? null,
      session: target,
    });
    const row = toAttendance(
      previous === undefined
        ? ctx.stores.attendance.insert({
            session_id: target.id,
            contact_id: contactId,
            attendance_key: `${target.id}|${contactId}`,
            source: "manual",
            makeup: false,
            ...patch,
          })
        : ctx.stores.attendance.update(previous.id, previous.version, patch)
    );
    if (row.version !== previous?.version) changed.add(target.id);
    return row;
  };

  const marked = (row: Attendance, previous: AttendanceStatus | null): void => {
    if (previous === row.status) return;
    ctx.emit({
      type: SCHEDULING_EVENTS.attendanceMarked,
      sessionId: row.sessionId,
      contactId: row.contactId,
      attendanceId: row.id,
      status: row.status,
      previousStatus: previous,
      source: row.source,
      rule: ruleOf(row.status),
      previousRule: previous === null ? null : ruleOf(previous),
    });
  };

  /** Seats freed in a session go to the waiting list in order, each as an offer that runs out. */
  const offerNext = (changed: Set<string>, target: Session): Attendance[] => {
    if (target.capacity === null || target.status !== "planned") return [];
    const now = ctx.nowMs();
    const start = ctx.instantOf(target.startsAt);
    if (now >= start) return [];
    const offered: Attendance[] = [];
    let rows = rowsOf(target.id);
    let waiting = rows.filter((row) => row.status === "waiting");
    while (waiting.length > 0 && seatsTaken(target, rows) < target.capacity) {
      const next = waiting[0] as Attendance;
      const expiresAt = new Date(
        offerExpiry(now, start, ctx.offers)
      ).toISOString();
      const row = put(
        changed,
        target,
        next.contactId,
        next,
        {
          status: "offered",
          offered_at: new Date(now).toISOString(),
          offer_expires_at: expiresAt,
        },
        "update"
      );
      offered.push(row);
      ctx.emit({
        type: SCHEDULING_EVENTS.attendanceOffered,
        sessionId: target.id,
        contactId: row.contactId,
        attendanceId: row.id,
        expiresAt,
      });
      rows = rowsOf(target.id);
      waiting = rows.filter((each) => each.status === "waiting");
    }
    return offered;
  };

  /** Moves a session's roll call to closed or back to open; its board and its series with it. */
  const setClosed = (target: Session, at: string | null): Session => {
    ctx.guard({
      record: "session",
      op: at === null ? "reopen" : "close",
      value: target,
      previous: target,
      session: target,
    });
    const moved = toSession(
      ctx.stores.session.update(target.id, target.version, {
        status: at === null ? "planned" : "done",
        attendance_closed_at: at,
      })
    );
    ctx.writeHoldings("scheduling.session", moved.id, sessionHoldings(moved));
    if (moved.seriesId !== null) ctx.touch("series", moved.seriesId);
    return moved;
  };

  const attendance: SchedulingApi["attendance"] = {
    mark: (
      sessionId: string,
      contactId: string,
      status: MarkStatus,
      source: AttendanceSource,
      options: MarkOptions = {}
    ): Attendance => {
      checkContact(contactId);
      if (!(MARK_STATUSES as readonly string[]).includes(status))
        ctx.invalid({ status: ctx.texts.fields.notMarkable });
      if (!(ATTENDANCE_SOURCES as readonly string[]).includes(source))
        ctx.invalid({ source: ctx.texts.fields.invalid });
      return ctx.tx(() =>
        withParts((changed) => {
          const target = open(sessionId);
          const previous = rowOf(target.id, contactId);
          // The same mark again (a card read twice) keeps the first one and its time.
          if (
            previous?.status === status &&
            previous.source === source &&
            (options.makeup ?? previous.makeup) === previous.makeup &&
            (options.note ?? previous.note) === previous.note
          )
            return previous;
          const row = put(
            changed,
            target,
            contactId,
            previous,
            {
              status,
              source,
              marked_at: ctx.data.now(),
              waitlist_no: null,
              offered_at: null,
              offer_expires_at: null,
              ...(options.makeup === undefined
                ? {}
                : { makeup: options.makeup }),
              ...(options.note === undefined ? {} : { note: options.note }),
            },
            previous === undefined ? "insert" : "update"
          );
          marked(row, previous?.status ?? null);
          return row;
        })
      );
    },

    unmark: (
      sessionId: string,
      contactId: string,
      { version, previous }: UnmarkInput
    ): Attendance | null => {
      checkContact(contactId);
      if (previous !== null && !ATTENDANCE_STATUSES.includes(previous.status))
        ctx.invalid({ status: ctx.texts.fields.invalid });
      return ctx.tx(() =>
        withParts((changed) => {
          const target = open(sessionId);
          const row = {
            ...ctx.found(rowOf(target.id, contactId), "attendance"),
            // The mark's own version: a row changed since is refused.
            version: ctx.versionOf(version),
          };
          if (
            target.attendanceClosedAt !== null &&
            !MARKS.includes(previous?.status as AttendanceStatus)
          )
            ctx.fail("attendanceClosed", {}, {}, { status: target.status });
          if (previous !== null) {
            const back = put(
              changed,
              target,
              contactId,
              row,
              {
                status: previous.status,
                source: previous.source,
                makeup: previous.makeup,
                note: previous.note,
                marked_at: previous.markedAt,
                waitlist_no: previous.waitlistNo,
                offered_at: previous.offeredAt,
                offer_expires_at: previous.offerExpiresAt,
              },
              "update"
            );
            marked(back, row.status);
            return back;
          }
          ctx.guard({
            record: "attendance",
            op: "delete",
            value: row,
            previous: row,
            session: target,
          });
          ctx.stores.attendance.remove(row.id, row.version);
          changed.add(target.id);
          ctx.emit({
            type: SCHEDULING_EVENTS.attendanceUnmarked,
            sessionId: target.id,
            contactId,
            attendanceId: row.id,
            previousStatus: row.status,
            previousRule: ruleOf(row.status),
          });
          return null;
        })
      );
    },

    close: (sessionId: string): CloseResult =>
      ctx.tx(() => {
        const target = open(sessionId);
        if (target.attendanceClosedAt !== null)
          ctx.fail("attendanceClosed", {}, {}, { status: target.status });
        const closed = setClosed(target, ctx.data.now());
        const rows = rowsOf(closed.id).map((row) => ({
          ...row,
          rule: ruleOf(row.status),
        }));
        ctx.emit({
          type: SCHEDULING_EVENTS.attendanceClosed,
          sessionId: closed.id,
          attendance: rows.map((row) => ({
            attendanceId: row.id,
            contactId: row.contactId,
            status: row.status,
            rule: row.rule,
          })),
        });
        return { session: closed, attendance: rows };
      }),

    reopen: (sessionId: string): Session =>
      ctx.tx(() => {
        const target = open(sessionId);
        if (target.attendanceClosedAt === null)
          ctx.fail("attendanceNotClosed", {}, {}, { status: target.status });
        const reopened = setClosed(target, null);
        ctx.emit({
          type: SCHEDULING_EVENTS.attendanceReopened,
          sessionId: reopened.id,
        });
        return reopened;
      }),

    list: (sessionId: string): Attendance[] => rowsOf(session(sessionId).id),

    history: (query) => {
      checkContact(query.contactId);
      const where = whereOf();
      where.add(
        "a.contact_id = ? AND a.deleted_at IS NULL AND s.deleted_at IS NULL",
        query.contactId
      );
      if (query.from !== undefined || query.to !== undefined) {
        const stretch = ctx.stretchOf(query.from, query.to);
        where.add(
          "s.starts_at >= ? AND s.starts_at < ?",
          stretch.startsAt,
          stretch.endsAt
        );
      }
      const { where: clause, params } = where.build() as {
        where: string;
        params: never[];
      };
      return ctx
        .all<Row>(
          `SELECT a.id AS attendance_id, s.id AS session_id FROM scheduling_attendance a
             JOIN scheduling_session s ON s.id = a.session_id WHERE ${clause} ORDER BY s.starts_at, a.id`,
          ...params
        )
        .map((row) => ({
          attendance: toAttendance(
            ctx.stores.attendance.require(row.attendance_id as string)
          ),
          session: session(row.session_id as string),
        }));
    },

    enroll: (
      sessionId: string,
      contactId: string,
      options = {}
    ): Attendance => {
      checkContact(contactId);
      if (
        options.source !== undefined &&
        !(ATTENDANCE_SOURCES as readonly string[]).includes(options.source)
      )
        ctx.invalid({ source: ctx.texts.fields.invalid });
      return ctx.tx(() =>
        withParts((changed) => {
          const target = open(sessionId);
          const previous = rowOf(target.id, contactId);
          const over = options.overCapacity === true;
          // One on the waiting list is let in past the capacity, as they were written there.
          const waiting =
            over && previous?.status === "waiting" ? previous : undefined;
          if (
            previous !== undefined &&
            waiting === undefined &&
            !GONE.includes(previous.status)
          )
            ctx.fail("alreadyEnrolled", {}, {}, { status: previous.status });
          const rows = rowsOf(target.id);
          const full =
            !over &&
            target.capacity !== null &&
            seatsTaken(target, rows) >= target.capacity;
          const lastPlace = Math.max(
            0,
            ...rows.map((row) => row.waitlistNo ?? 0)
          );
          return put(
            changed,
            target,
            contactId,
            previous,
            {
              status: full ? "waiting" : "enrolled",
              waitlist_no: full ? lastPlace + 1 : null,
              offered_at: null,
              offer_expires_at: null,
              marked_at: null,
              source: options.source ?? waiting?.source ?? "manual",
              makeup: options.makeup ?? waiting?.makeup ?? false,
              note: options.note ?? waiting?.note ?? null,
            },
            previous === undefined ? "insert" : "update"
          );
        })
      );
    },

    cancel: (sessionId: string, contactId: string): Attendance => {
      checkContact(contactId);
      return ctx.tx(() =>
        withParts((changed) => {
          const target = open(sessionId);
          const previous = ctx.found(rowOf(target.id, contactId), "attendance");
          if (!CANCELLABLE.includes(previous.status))
            ctx.fail(
              "notCancellable",
              { status: previous.status },
              {},
              { status: previous.status }
            );
          const window =
            target.cancelWindowMin ?? ctx.options.cancelWindowMin ?? null;
          const onTime =
            previous.status === "waiting" ||
            cancelledOnTime(target.startsAt, ctx.nowWall(), window);
          const row = put(
            changed,
            target,
            contactId,
            previous,
            {
              status: onTime ? "cancelled_on_time" : "cancelled_late",
              waitlist_no: null,
              offered_at: null,
              offer_expires_at: null,
              marked_at: ctx.data.now(),
            },
            "update"
          );
          marked(row, previous.status);
          if (previous.status !== "waiting") offerNext(changed, target);
          return row;
        })
      );
    },

    acceptOffer: (sessionId: string, contactId: string): Attendance => {
      checkContact(contactId);
      return ctx.tx(() =>
        withParts((changed) => {
          const target = open(sessionId);
          const previous = rowOf(target.id, contactId);
          if (previous?.status !== "offered")
            return ctx.fail(
              "noOffer",
              {},
              {},
              { status: previous?.status ?? null }
            );
          if (
            (previous.offerExpiresAt as string) <=
            new Date(ctx.nowMs()).toISOString()
          )
            ctx.fail("offerExpired", {}, {}, { status: previous.status });
          return put(
            changed,
            target,
            contactId,
            previous,
            { status: "enrolled", waitlist_no: null },
            "update"
          );
        })
      );
    },

    expireOffers: (): OfferSweep =>
      ctx.tx(() =>
        withParts((changed) => {
          const now = new Date(ctx.nowMs()).toISOString();
          const expired = ctx
            .all(
              "SELECT * FROM scheduling_attendance WHERE status = 'offered' AND offer_expires_at <= ? AND deleted_at IS NULL ORDER BY offer_expires_at, id",
              now
            )
            .map(toAttendance)
            .map((row) => {
              const target = session(row.sessionId);
              return put(
                changed,
                target,
                row.contactId,
                row,
                { status: "offer_expired", waitlist_no: null },
                "update"
              );
            });
          const offered = [
            ...new Set(expired.map((row) => row.sessionId)),
          ].flatMap((id) => offerNext(changed, session(id)));
          return { expired, offered };
        })
      ),
  };

  const statusRules: SchedulingApi["statusRules"] = {
    save: (input: StatusRuleInput): StatusRule => {
      ctx.invalid(validateStatusRuleInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const row = ruleRow(input.status);
        const current = toRule(input.status, row);
        const values = {
          deducts: input.deducts ?? current.deducts,
          counts_absence: input.countsAbsence ?? current.countsAbsence,
          notifies: input.notifies ?? current.notifies,
          grants_makeup: input.grantsMakeup ?? current.grantsMakeup,
          counts_for_pay: input.countsForPay ?? current.countsForPay,
          notify_delay_min: input.notifyDelayMin ?? current.notifyDelayMin,
        };
        return toRule(
          input.status,
          row === undefined
            ? ctx.stores.statusRule.insert({ status: input.status, ...values })
            : ctx.stores.statusRule.update(
                row.id as string,
                ctx.versionOf(input.version),
                values
              )
        );
      });
    },
    list: (): StatusRule[] => ATTENDANCE_STATUSES.map(ruleOf),
  };

  /** Sessions with seats left in a stretch (make-up lessons): planned, by the filter. */
  const freeSlots: SchedulingApi["freeSlots"] = ({
    filter = {},
    from,
    to,
  }): FreeSlot[] => {
    const stretch = ctx.stretchOf(from, to);
    const where = whereOf();
    where.add(
      "status = 'planned' AND starts_at >= ? AND starts_at < ?",
      stretch.startsAt,
      stretch.endsAt
    );
    const {
      kind,
      groupType,
      groupIds,
      branch,
      resourceId,
      exclude = [],
      seats = 1,
      match,
    }: SlotFilter = filter;
    if (kind !== undefined) where.add("kind = ?", kind);
    if (groupType !== undefined) where.add("group_type = ?", groupType);
    if (branch !== undefined) where.add("branch IS ?", branch);
    if (resourceId !== undefined)
      where.add(
        "EXISTS (SELECT 1 FROM json_each(resources) WHERE json_extract(value, '$.resourceId') = ?)",
        resourceId
      );
    const skip = new Set<string>(exclude);
    return ctx.stores.session
      .list({ ...where.build(), orderBy: "starts_at, id" })
      .map(toSession)
      .filter(
        (each) =>
          !skip.has(each.id) &&
          (groupIds === undefined ||
            (each.groupId !== null && groupIds.includes(each.groupId))) &&
          (match === undefined || match(each))
      )
      .map((each) => ({
        session: each,
        seatsLeft:
          each.capacity === null
            ? null
            : each.capacity - seatsTaken(each, rowsOf(each.id)),
      }))
      .filter((slot) => slot.seatsLeft === null || slot.seatsLeft >= seats);
  };

  return { attendance, statusRules, freeSlots };
};

export { createAttendance };
