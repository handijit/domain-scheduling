import type {
  APPOINTMENT_STATUSES,
  ATTENDANCE_SOURCES,
  ATTENDANCE_STATUSES,
  CONFLICT_KINDS,
  HALF_DAY_RULES,
  HOLIDAY_BEHAVIORS,
  MARK_STATUSES,
  RESOURCE_STATUSES,
  SESSION_STATUSES,
} from "../constants/scheduling.constants";
import type {
  AppointmentId,
  AttendanceId,
  AvailabilityId,
  CalendarExceptionId,
  CalendarId,
  PlanEntryId,
  ResourceId,
  SeriesId,
  SessionId,
  StatusRuleId,
} from "./ids";

type ResourceStatus = (typeof RESOURCE_STATUSES)[number];
type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
type SessionStatus = (typeof SESSION_STATUSES)[number];
type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
type MarkStatus = (typeof MARK_STATUSES)[number];
type AttendanceSource = (typeof ATTENDANCE_SOURCES)[number];
type ConflictKind = (typeof CONFLICT_KINDS)[number];
type HalfDayRule = (typeof HALF_DAY_RULES)[number];
type HolidayBehavior = (typeof HOLIDAY_BEHAVIORS)[number];
/** The common columns a record shows (data contract §3). */
type RecordMeta = {
  version: number;
  createdAt: string;
  updatedAt: string;
};
/** A stretch of a day: `HH:MM` to `HH:MM`, the end after the start (`00:00` is midnight). */
type TimeRange = {
  start: string;
  end: string;
};
/** A resource a record holds, with how many units of it (a countable resource; 1 otherwise). */
type ResourceUse = {
  resourceId: ResourceId;
  quantity: number;
  /**
   * The minutes the resource stays taken after the record ends (hazırlık payı: a room aired, a
   * device cleaned); left out when there are none.
   */
  prepMin?: number;
};
/** A resource (kaynak): what an appointment, a session or a plan entry takes. */
type Resource = RecordMeta & {
  id: ResourceId;
  /** `person`, `object`, `countable`, or a kind the engine registered (`lift`). */
  kind: string;
  name: string;
  /** A short code, or null. */
  code: string | null;
  /** The record it is (data contract §2): `employee.staff`, `asset.object`, … or null (a lift). */
  subjectType: string | null;
  subjectId: string | null;
  /** Skills (uzmanlık): `mekanik`, `elektrik`, `B1`, … as the program names them. */
  skills: string[];
  status: ResourceStatus;
  /** The branch it belongs to (an `access` scope unit id), or null. */
  branch: string | null;
  /** The region it serves (candidates by region), or null for every region. */
  region: string | null;
  /** Its own working calendar, or null for its branch's (or the company's). */
  calendarId: CalendarId | null;
  /** The minutes of work it takes on in a day (günlük kapasite), or null. */
  dailyCapacityMin: number | null;
  /** The sector's fields (a lift's type and load in kg), as JSON. */
  attributes: Record<string, unknown>;
  sortOrder: number;
  note: string | null;
};
/** A resource's open hours on a weekday, or a day it keeps other hours or is away. */
type Availability = RecordMeta & {
  id: AvailabilityId;
  resourceId: ResourceId;
  /** 1 Monday … 7 Sunday, for a weekly row; null for a dated one. */
  weekday: number | null;
  /** The day of a dated row; null for a weekly one. */
  date: string | null;
  /** The hours; null on a dated row that takes the whole day away. */
  start: string | null;
  end: string | null;
  /** False: the hours (or the day) are taken away (leave, a closed hall). */
  available: boolean;
  /** The days a weekly row is in force; null: no bound. */
  validFrom: string | null;
  validTo: string | null;
  note: string | null;
};
/** The hours of each weekday, `1` Monday … `7` Sunday; a missing day is closed. */
type WeekHours = Partial<
  Record<"1" | "2" | "3" | "4" | "5" | "6" | "7", TimeRange[]>
>;
/** A working calendar (çalışma takvimi): weekly hours and the public holidays. */
type WorkingCalendar = RecordMeta & {
  id: CalendarId;
  name: string;
  /** The branch it is for; null: the company's (the default). */
  branch: string | null;
  /** Only the resources that name it keep it: no branch's calendar, and not the company's. */
  forResources: boolean;
  hours: WeekHours;
  /** Whether public holidays (`@handijitcom/tr-codes`) close it. */
  observeHolidays: boolean;
  /** An eve (a holiday from 13:00): a workday, or closed from 13:00. */
  halfDays: HalfDayRule;
  note: string | null;
};
/**
 * A day a calendar keeps other hours, or closes, or opens on a holiday (resmî tatil ve kapalı
 * gün). Its hours when given; without hours the day is worked as usual (`behavior: "work"`),
 * open until 13:00 (`halfDay`), or closed.
 */
type CalendarException = RecordMeta & {
  id: CalendarExceptionId;
  calendarId: CalendarId;
  date: string;
  /** The hours of the day; empty: see `behavior` and `halfDay`. */
  hours: TimeRange[];
  name: string | null;
  /** A half day (yarım gün): without hours, open until 13:00. */
  halfDay: boolean;
  /** What work that falls on the day does (davranış): moves on, is left out, or is done. */
  behavior: HolidayBehavior;
};
/** A public holiday on a day, as the calendar saw it. */
type HolidayInfo = {
  name: string;
  halfDay: boolean;
};
/** A day of a working calendar. */
type CalendarDay = {
  date: string;
  /** The open hours; empty when closed. */
  hours: TimeRange[];
  holidays: HolidayInfo[];
  /** The exception that set the day, if any. */
  exception: string | null;
  /** The exception's behavior; null when no exception set the day. */
  behavior: HolidayBehavior | null;
  /** The calendar read, or null when there is none (the day is open all day). */
  calendarId: CalendarId | null;
};
/** An appointment (randevu): local wall-clock times over one or more resources. */
type Appointment = RecordMeta & {
  id: AppointmentId;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  title: string | null;
  /** The customer it is for (a `@handijitcom/domain-party` account, `party.account`), or null. */
  accountId: string | null;
  /** The record it is about (a vehicle: `asset.object`), or null. */
  subjectType: string | null;
  subjectId: string | null;
  /** The record it became on intake (`workorder.work_order`), or null. */
  linkType: string | null;
  linkId: string | null;
  branch: string | null;
  resources: ResourceUse[];
  note: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  /** The reason a conflict was overridden with, or null. */
  overrideReason: string | null;
};
/** What a session is made from, shared by a session and its series. */
type SessionFields = {
  /** `group`, `one_to_one`, `reservation`, `event`, … as the program names it. */
  kind: string;
  title: string | null;
  /** The group it is for (`membership.group`), with its name copied for display, or null. */
  groupType: string | null;
  groupId: string | null;
  groupName: string | null;
  durationMin: number;
  /** The seats (kontenjan); null: no limit. */
  capacity: number | null;
  branch: string | null;
  resources: ResourceUse[];
  /** The cancellation window in minutes; null: the service's. */
  cancelWindowMin: number | null;
  note: string | null;
};
/** A session (seans, ders): a start and a duration over resources, with participants. */
type Session = RecordMeta &
  SessionFields & {
    id: SessionId;
    startsAt: string;
    endsAt: string;
    status: SessionStatus;
    seriesId: SeriesId | null;
    /** The occurrence of its series it is (unique), or null. */
    occurrenceKey: string | null;
    /** Changed apart from its series: a later change of the series leaves it alone. */
    detached: boolean;
    cancelReason: string | null;
    cancelledAt: string | null;
    /** When its roll call was closed, or null. */
    attendanceClosedAt: string | null;
    overrideReason: string | null;
  };
/** A recurring series of sessions: a `@handijitcom/recurrence` rule with a time of day. */
type Series = RecordMeta &
  SessionFields & {
    id: SeriesId;
    /** The rule; its `time` is the sessions' start. */
    rule: Record<string, unknown>;
    /** The last day sessions were written for. */
    until: string;
    overrideReason: string | null;
  };
/** A resource plan entry (kaynak planı): an engine's record on resources (a work order). */
type PlanEntry = RecordMeta & {
  id: PlanEntryId;
  /** The record (`workorder.work_order`) and its id. */
  ownerType: string;
  ownerId: string;
  /** The group it was saved with (`plan.saveGroup`: an appointment whose steps it is), or null. */
  groupType: string | null;
  groupId: string | null;
  title: string | null;
  startsAt: string;
  endsAt: string;
  branch: string | null;
  resources: ResourceUse[];
  note: string | null;
  overrideReason: string | null;
};
/** A participant of a session (katılım). */
type Attendance = RecordMeta & {
  id: AttendanceId;
  sessionId: SessionId;
  /** The participant (a `@handijitcom/domain-party` contact id). */
  contactId: string;
  status: AttendanceStatus;
  /** The place on the waiting list, or null. */
  waitlistNo: number | null;
  offeredAt: string | null;
  offerExpiresAt: string | null;
  /** When it was marked, or null. */
  markedAt: string | null;
  source: AttendanceSource;
  /** A make-up lesson (telafi). */
  makeup: boolean;
  note: string | null;
};
/** What an attendance status does (durum kuralı); the engine acts on it. */
type StatusFlags = {
  /** One unit of the entitlement is used (hak düşer). */
  deducts: boolean;
  /** It counts as an absence (devamsızlığa sayılır). */
  countsAbsence: boolean;
  /** A message goes out (bildirim gider), after `notifyDelayMin`. */
  notifies: boolean;
  /** A make-up right is born (telafi doğurur). */
  grantsMakeup: boolean;
  /** It counts for the teacher's pay (hakedişe sayılır). */
  countsForPay: boolean;
  /** Minutes to wait before the message goes out. */
  notifyDelayMin: number;
};
/** The rule of an attendance status: stored, or the default (`stored: false`, no id). */
type StatusRule = StatusFlags & {
  status: AttendanceStatus;
  stored: boolean;
  id: StatusRuleId | null;
  version: number | null;
};
/** A conflicting record, in full when it is in the user's scope. */
type ConflictItem =
  | {
      visible: true;
      ownerType: string;
      ownerId: string;
      title: string | null;
      branch: string | null;
      branchName: string | null;
      groupName: string | null;
      startsAt: string;
      endsAt: string;
    }
  | {
      /** Out of scope: the branch, the day and hours, the group's name; nothing else. */
      visible: false;
      branchName: string | null;
      groupName: string | null;
      startsAt: string;
      endsAt: string;
    };
/** Why a resource cannot take a record at its time. */
type Conflict = {
  kind: ConflictKind;
  resourceId: ResourceId;
  resourceName: string;
  /** The stretch of the record being written that meets the problem. */
  startsAt: string;
  endsAt: string;
  /** The record met (`overlap`, `capacity`), or null. */
  item: ConflictItem | null;
  /** A countable resource's units and the most in use at once with this record (`capacity`). */
  capacity: number | null;
  used: number | null;
  /** A sector constraint's name and its reason (`constraint` only). */
  rule?: string;
  reason?: string;
};
/** A resource's holding of a record on the board (the derived `scheduling_allocation`). */
type Allocation = {
  ownerType: string;
  ownerId: string;
  resourceId: ResourceId;
  quantity: number;
  startsAt: string;
  /** When the resource comes free: the record's end, and its preparation after it. */
  endsAt: string;
  /** The minutes of `endsAt` that are preparation; left out when there are none. */
  prepMin?: number;
  branch: string | null;
  title: string | null;
  groupName: string | null;
  status: string;
};
/** A stretch of wall time, `[startsAt, endsAt)`. */
type Stretch = { startsAt: string; endsAt: string };

/** A holding of a resource during a stretch, by how many units. */
type Holding = Stretch & { quantity: number };

export type {
  Allocation,
  Appointment,
  AppointmentStatus,
  Attendance,
  AttendanceSource,
  AttendanceStatus,
  Availability,
  CalendarDay,
  CalendarException,
  Conflict,
  ConflictItem,
  ConflictKind,
  HalfDayRule,
  Holding,
  HolidayBehavior,
  HolidayInfo,
  MarkStatus,
  PlanEntry,
  RecordMeta,
  Resource,
  ResourceStatus,
  ResourceUse,
  Series,
  Session,
  SessionFields,
  SessionStatus,
  StatusFlags,
  StatusRule,
  Stretch,
  TimeRange,
  WeekHours,
  WorkingCalendar,
};
