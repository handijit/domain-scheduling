import type { Id } from "@handijitcom/data";

/** A resource (kaynak, `scheduling_resource`): a person, an object, a countable resource. */
type ResourceId = Id<"scheduling.resource">;
/** A resource's open hours or a day it is away (kaynak uygunluğu, `scheduling_availability`). */
type AvailabilityId = Id<"scheduling.availability">;
/** A working calendar (çalışma takvimi, `scheduling_calendar`). */
type CalendarId = Id<"scheduling.calendar">;
/** A day a working calendar keeps other hours or closes (`scheduling_calendar_exception`). */
type CalendarExceptionId = Id<"scheduling.calendar_exception">;
/** An appointment (randevu, `scheduling_appointment`). */
type AppointmentId = Id<"scheduling.appointment">;
/** A session (seans, ders, `scheduling_session`). */
type SessionId = Id<"scheduling.session">;
/** A recurring series of sessions (tekrarlayan seans, `scheduling_series`). */
type SeriesId = Id<"scheduling.series">;
/** A resource plan entry for an engine's record (kaynak planı, `scheduling_plan`). */
type PlanEntryId = Id<"scheduling.plan">;
/** A participant of a session (katılım, `scheduling_attendance`). */
type AttendanceId = Id<"scheduling.attendance">;
/** The rule of an attendance status (durum kuralı, `scheduling_status_rule`). */
type StatusRuleId = Id<"scheduling.status_rule">;

export type {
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
};
