import type { SchedulingErrorCode, SchedulingRefusal } from "../types/errors";
import type { AttendanceStatus, StatusFlags } from "../types/model";

// The module's fixed lists and defaults. Values are English snake_case (data contract §2); the
// README maps them to the engine documents' Turkish names.

/**
 * The resource kinds the module knows by itself: a person (kişi: a mechanic, a teacher), an
 * object (nesne: a vehicle, a device, a room of `@handijitcom/domain-asset`) and a countable
 * resource (sayılabilir kaynak: eight machines, four lanes; its count is `domain-asset`'s). An
 * engine registers more (`resources.register`: the service engine's `lift` and `team`).
 */
const RESOURCE_KINDS = ["person", "object", "countable"] as const;

/** A resource's state: in service, or broken (a lift out of order is left out of suggestions). */
const RESOURCE_STATUSES = ["in_service", "broken"] as const;

/** An appointment's state. Only `booked`, `arrived` and `done` hold its resources. */
const APPOINTMENT_STATUSES = [
  "booked",
  "arrived",
  "done",
  "no_show",
  "cancelled",
] as const;

/** A session's state: planned, held (its attendance closed) or cancelled. */
const SESSION_STATUSES = ["planned", "done", "cancelled"] as const;

/**
 * A participant's state (katılım durumu). `enrolled` holds a seat, `waiting` is on the waiting
 * list, `offered` holds a seat until its offer times out (`offer_expired`); the marks follow, and
 * the two cancellations that the cancellation window tells apart.
 */
const ATTENDANCE_STATUSES = [
  "enrolled",
  "waiting",
  "offered",
  "offer_expired",
  "present",
  "absent",
  "late",
  "excused",
  "sick",
  "cancelled_on_time",
  "cancelled_late",
] as const;

/** The statuses a roll call marks (`attendance.mark`). */
const MARK_STATUSES = ["present", "absent", "late", "excused", "sick"] as const;

/** The statuses that hold a seat of a session with a capacity. */
const SEAT_STATUSES = [
  "enrolled",
  "offered",
  "present",
  "absent",
  "late",
  "excused",
  "sick",
] as const;

/**
 * Where a mark came from (kaynak): by hand, a card, a gate, a file, a paper roll-call sheet typed
 * back in (föy dönüşü) and a history import (geçmiş devam kayıtları).
 */
const ATTENDANCE_SOURCES = [
  "manual",
  "card",
  "turnstile",
  "file",
  "sheet",
  "import",
] as const;

/**
 * The session kinds the module knows by itself (the membership engine's core list): a group
 * lesson, a one-to-one lesson and a duet. A sector package adds its own (`reservation`, `event`,
 * `match`, `night_roll`; `sessions.registerKinds`); until a program registers one, any kind is
 * taken.
 */
const SESSION_KINDS = ["group", "one_to_one", "duet"] as const;

/** What a conflict is about; `constraint` is a sector package's planning rule (a room's gear). */
const CONFLICT_KINDS = [
  "overlap",
  "capacity",
  "unavailable",
  "closed",
  "out_of_service",
  "constraint",
] as const;

/** How a working calendar treats an eve (a holiday from 13:00): a workday, or closed from 13:00. */
const HALF_DAY_RULES = ["workday", "holiday"] as const;

/**
 * What a closed calendar day does to work that falls on it (davranış): moves to the next open
 * day (kaydır), is left out (atla), or the day is worked as usual (çalış).
 */
const HOLIDAY_BEHAVIORS = ["shift", "skip", "work"] as const;

/** The polymorphic types of the module's records (data contract §2: `<short name>.<entity>`). */
const SCHEDULING_RECORD_TYPES = Object.freeze({
  resource: "scheduling.resource",
  appointment: "scheduling.appointment",
  session: "scheduling.session",
  series: "scheduling.series",
  plan: "scheduling.plan",
  attendance: "scheduling.attendance",
} as const);

/** The event types the service raises inside its writes (`onEvent`, engine-kit's bus). */
const SCHEDULING_EVENTS = Object.freeze({
  attendanceMarked: "scheduling.attendance.marked",
  attendanceUnmarked: "scheduling.attendance.unmarked",
  attendanceClosed: "scheduling.attendance.closed",
  attendanceReopened: "scheduling.attendance.reopened",
  attendanceOffered: "scheduling.attendance.offered",
  sessionCancelled: "scheduling.session.cancelled",
  sessionReopened: "scheduling.session.reopened",
  appointmentSaved: "scheduling.appointment.saved",
  appointmentCancelled: "scheduling.appointment.cancelled",
  appointmentReopened: "scheduling.appointment.reopened",
  appointmentRemoved: "scheduling.appointment.removed",
} as const);

/** The journal event of a conflict a user overrode with a reason (data contract §7). */
const OVERRIDE_EVENT = "scheduling.conflict.overridden";

/**
 * The waiting list's offer timeouts: an offer stands 60 minutes, 15 when the session starts
 * within 180 minutes, and never past the session's start. The service takes others (`offers`).
 */
const DEFAULT_OFFERS = Object.freeze({
  minutes: 60,
  shortMinutes: 15,
  shortWithinMinutes: 180,
});

const flags = (
  deducts: boolean,
  countsAbsence: boolean,
  notifies: boolean,
  grantsMakeup: boolean,
  countsForPay: boolean
): StatusFlags => ({
  deducts,
  countsAbsence,
  notifies,
  grantsMakeup,
  countsForPay,
  notifyDelayMin: 0,
});

/**
 * What each attendance status does until the company saves its own rule: a mark that was held
 * uses a unit and counts for the teacher's pay; an absence counts, sends a message and gives a
 * make-up right; a leave or a sick note gives a make-up right without using a unit; a late
 * cancellation uses a unit and counts for pay. These are business defaults a sector package
 * changes, not legal rules.
 */
const DEFAULT_STATUS_RULES: Readonly<Record<AttendanceStatus, StatusFlags>> =
  Object.freeze({
    enrolled: flags(false, false, false, false, false),
    waiting: flags(false, false, false, false, false),
    offered: flags(false, false, false, false, false),
    offer_expired: flags(false, false, false, false, false),
    present: flags(true, false, false, false, true),
    absent: flags(true, true, true, true, false),
    late: flags(true, false, false, false, true),
    excused: flags(false, true, false, true, false),
    sick: flags(false, true, false, true, false),
    cancelled_on_time: flags(false, false, false, false, false),
    cancelled_late: flags(true, false, false, false, true),
  });

/**
 * The code each refusal carries (data contract §10); `details.reason` names the refusal itself,
 * so a screen tells apart two refusals of one code.
 */
const REFUSAL_CODES: Readonly<
  Record<Exclude<SchedulingRefusal, "periodLocked">, SchedulingErrorCode>
> = Object.freeze({
  invalid: "INVALID",
  notFound: "NOT_FOUND",
  unknownKind: "INVALID",
  resolverRequired: "INVALID",
  subjectNotFound: "NOT_FOUND",
  noResource: "NOT_FOUND",
  conflict: "CONFLICT",
  outsideHolidayCalendar: "INVALID",
  calendarExists: "INVALID",
  notCancellable: "WRONG_STATUS",
  notCancelled: "WRONG_STATUS",
  sessionCancelled: "WRONG_STATUS",
  attendanceClosed: "WRONG_STATUS",
  attendanceNotClosed: "WRONG_STATUS",
  hasAttendance: "BLOCKED",
  pastDay: "BLOCKED",
  alreadyEnrolled: "WRONG_STATUS",
  noOffer: "WRONG_STATUS",
  offerExpired: "WRONG_STATUS",
  tooManyOccurrences: "LIMIT_REACHED",
});

/** The longest stretch a query or a series covers, in days. */
const MAX_RANGE_DAYS = 400;
/** The longest session or step of a slot search, in minutes (7 days). */
const MAX_DURATION_MIN = 10_080;
/** The longest appointment or plan entry, in days: a stay lasts weeks, a wrong year is caught. */
const MAX_STRETCH_DAYS = 366;
/** The most occurrences one series writes in one call. */
const MAX_SERIES_OCCURRENCES = 1_000;
/** The longest preparation after a record on a resource, in minutes (a day). */
const MAX_PREP_MIN = 1_440;
/** The most entries one group of the plan holds. */
const MAX_GROUP_ENTRIES = 100;
/** The longest stretch a slot search looks through, in days. */
const MAX_SLOT_DAYS = 92;
/** The most starting times one slot search gives. */
const MAX_SLOTS = 100;
/** A slot search's grid (minutes) and how many starting times it gives, unless told. */
const DEFAULT_SLOTS = Object.freeze({ gridMin: 5, limit: 10 });

export {
  APPOINTMENT_STATUSES,
  ATTENDANCE_SOURCES,
  ATTENDANCE_STATUSES,
  CONFLICT_KINDS,
  DEFAULT_OFFERS,
  DEFAULT_SLOTS,
  DEFAULT_STATUS_RULES,
  HALF_DAY_RULES,
  HOLIDAY_BEHAVIORS,
  MARK_STATUSES,
  MAX_DURATION_MIN,
  MAX_GROUP_ENTRIES,
  MAX_PREP_MIN,
  MAX_RANGE_DAYS,
  MAX_SERIES_OCCURRENCES,
  MAX_SLOT_DAYS,
  MAX_SLOTS,
  MAX_STRETCH_DAYS,
  OVERRIDE_EVENT,
  REFUSAL_CODES,
  RESOURCE_KINDS,
  RESOURCE_STATUSES,
  SCHEDULING_EVENTS,
  SCHEDULING_RECORD_TYPES,
  SEAT_STATUSES,
  SESSION_KINDS,
  SESSION_STATUSES,
};
