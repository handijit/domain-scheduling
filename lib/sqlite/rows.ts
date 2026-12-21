import type { Row } from "@handijitcom/data";
import { addMinutes } from "@handijitcom/domain-scheduling";
import type {
  Allocation,
  Appointment,
  AppointmentId,
  AppointmentStatus,
  Attendance,
  AttendanceId,
  AttendanceSource,
  AttendanceStatus,
  Availability,
  AvailabilityId,
  CalendarException,
  CalendarExceptionId,
  CalendarId,
  HalfDayRule,
  HolidayBehavior,
  PlanEntry,
  PlanEntryId,
  Resource,
  ResourceId,
  ResourceStatus,
  ResourceUse,
  Series,
  SeriesId,
  Session,
  SessionFields,
  SessionId,
  SessionStatus,
  TimeRange,
  WeekHours,
  WorkingCalendar,
} from "@handijitcom/domain-scheduling";

// Rows as SQLite gives them, turned into the module's records (camelCase, booleans, branded
// ids, parsed JSON). Nothing here reads the database.

const text = (row: Row, column: string): string => row[column] as string;
const maybe = (row: Row, column: string): string | null =>
  (row[column] as string | null) ?? null;
const int = (row: Row, column: string): number => row[column] as number;
const maybeInt = (row: Row, column: string): number | null =>
  (row[column] as number | null) ?? null;
const bool = (row: Row, column: string): boolean =>
  row[column] === 1 || row[column] === true;
const json = <T>(row: Row, column: string): T =>
  JSON.parse(text(row, column)) as T;

const meta = (row: Row) => ({
  version: int(row, "version"),
  createdAt: text(row, "created_at"),
  updatedAt: text(row, "updated_at"),
});

const toResource = (row: Row): Resource => ({
  id: text(row, "id") as ResourceId,
  kind: text(row, "kind"),
  name: text(row, "name"),
  code: maybe(row, "code"),
  subjectType: maybe(row, "subject_type"),
  subjectId: maybe(row, "subject_id"),
  skills: json<string[]>(row, "skills"),
  status: text(row, "status") as ResourceStatus,
  branch: maybe(row, "branch"),
  region: maybe(row, "region"),
  calendarId: maybe(row, "calendar_id") as CalendarId | null,
  dailyCapacityMin: maybeInt(row, "daily_capacity_min"),
  attributes: json<Record<string, unknown>>(row, "attributes"),
  sortOrder: int(row, "sort_order"),
  note: maybe(row, "note"),
  ...meta(row),
});

const toAvailability = (row: Row): Availability => ({
  id: text(row, "id") as AvailabilityId,
  resourceId: text(row, "resource_id") as ResourceId,
  weekday: maybeInt(row, "weekday"),
  date: maybe(row, "date"),
  start: maybe(row, "starts_at"),
  end: maybe(row, "ends_at"),
  available: bool(row, "available"),
  validFrom: maybe(row, "valid_from"),
  validTo: maybe(row, "valid_to"),
  note: maybe(row, "note"),
  ...meta(row),
});

const toCalendar = (row: Row): WorkingCalendar => ({
  id: text(row, "id") as CalendarId,
  name: text(row, "name"),
  branch: maybe(row, "branch"),
  // A key of its own without a branch: neither a branch's calendar nor the company's (empty key).
  forResources: row.branch === null && row.branch_key !== "",
  hours: json<WeekHours>(row, "hours"),
  observeHolidays: bool(row, "observe_holidays"),
  halfDays: text(row, "half_days") as HalfDayRule,
  note: maybe(row, "note"),
  ...meta(row),
});

const toException = (row: Row): CalendarException => ({
  id: text(row, "id") as CalendarExceptionId,
  calendarId: text(row, "calendar_id") as CalendarId,
  date: text(row, "date"),
  hours: json<TimeRange[]>(row, "hours"),
  name: maybe(row, "name"),
  halfDay: bool(row, "half_day"),
  behavior: text(row, "behavior") as HolidayBehavior,
  ...meta(row),
});

const toAppointment = (row: Row): Appointment => ({
  id: text(row, "id") as AppointmentId,
  startsAt: text(row, "starts_at"),
  endsAt: text(row, "ends_at"),
  status: text(row, "status") as AppointmentStatus,
  title: maybe(row, "title"),
  accountId: maybe(row, "account_id"),
  subjectType: maybe(row, "subject_type"),
  subjectId: maybe(row, "subject_id"),
  linkType: maybe(row, "link_type"),
  linkId: maybe(row, "link_id"),
  branch: maybe(row, "branch"),
  resources: json<ResourceUse[]>(row, "resources"),
  note: maybe(row, "note"),
  cancelReason: maybe(row, "cancel_reason"),
  cancelledAt: maybe(row, "cancelled_at"),
  overrideReason: maybe(row, "override_reason"),
  ...meta(row),
});

const sessionFields = (row: Row): SessionFields => ({
  kind: text(row, "kind"),
  title: maybe(row, "title"),
  groupType: maybe(row, "group_type"),
  groupId: maybe(row, "group_id"),
  groupName: maybe(row, "group_name"),
  durationMin: int(row, "duration_min"),
  capacity: maybeInt(row, "capacity"),
  branch: maybe(row, "branch"),
  resources: json<ResourceUse[]>(row, "resources"),
  cancelWindowMin: maybeInt(row, "cancel_window_min"),
  note: maybe(row, "note"),
});

const toSession = (row: Row): Session => ({
  id: text(row, "id") as SessionId,
  ...sessionFields(row),
  startsAt: text(row, "starts_at"),
  endsAt: addMinutes(text(row, "starts_at"), int(row, "duration_min")),
  status: text(row, "status") as SessionStatus,
  seriesId: maybe(row, "series_id") as SeriesId | null,
  occurrenceKey: maybe(row, "occurrence_key"),
  detached: bool(row, "detached"),
  cancelReason: maybe(row, "cancel_reason"),
  cancelledAt: maybe(row, "cancelled_at"),
  attendanceClosedAt: maybe(row, "attendance_closed_at"),
  overrideReason: maybe(row, "override_reason"),
  ...meta(row),
});

const toSeries = (row: Row): Series => ({
  id: text(row, "id") as SeriesId,
  ...sessionFields(row),
  rule: json<Record<string, unknown>>(row, "rule"),
  until: text(row, "until_date"),
  overrideReason: maybe(row, "override_reason"),
  ...meta(row),
});

const toPlanEntry = (row: Row): PlanEntry => ({
  id: text(row, "id") as PlanEntryId,
  ownerType: text(row, "owner_type"),
  ownerId: text(row, "owner_id"),
  groupType: maybe(row, "group_type"),
  groupId: maybe(row, "group_id"),
  title: maybe(row, "title"),
  startsAt: text(row, "starts_at"),
  endsAt: text(row, "ends_at"),
  branch: maybe(row, "branch"),
  resources: json<ResourceUse[]>(row, "resources"),
  note: maybe(row, "note"),
  overrideReason: maybe(row, "override_reason"),
  ...meta(row),
});

const toAttendance = (row: Row): Attendance => ({
  id: text(row, "id") as AttendanceId,
  sessionId: text(row, "session_id") as SessionId,
  contactId: text(row, "contact_id"),
  status: text(row, "status") as AttendanceStatus,
  waitlistNo: maybeInt(row, "waitlist_no"),
  offeredAt: maybe(row, "offered_at"),
  offerExpiresAt: maybe(row, "offer_expires_at"),
  markedAt: maybe(row, "marked_at"),
  source: text(row, "source") as AttendanceSource,
  makeup: bool(row, "makeup"),
  note: maybe(row, "note"),
  ...meta(row),
});

const toAllocation = (row: Row): Allocation => ({
  ownerType: text(row, "owner_type"),
  ownerId: text(row, "owner_id"),
  resourceId: text(row, "resource_id") as ResourceId,
  quantity: int(row, "units"),
  startsAt: text(row, "starts_at"),
  endsAt: text(row, "ends_at"),
  ...(row.prep_min === null ? {} : { prepMin: int(row, "prep_min") }),
  branch: maybe(row, "branch"),
  title: maybe(row, "title"),
  groupName: maybe(row, "group_name"),
  status: text(row, "status"),
});

export {
  toAllocation,
  toAppointment,
  toAttendance,
  toAvailability,
  toCalendar,
  toException,
  toPlanEntry,
  toResource,
  toSeries,
  toSession,
};
