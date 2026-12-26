import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "scheduling_";

// The module's tables as `@handijitcom/data`'s table registry knows them (data contract §2): the
// class of each, its columns with their types and the fields folded into `search`. The store, the
// sync and the export archive read these declarations; `SCHEDULING_SCHEMA_SQL` makes the same
// tables. A resource points at the record it is polymorphically (`employee.staff`,
// `asset.object`); a countable resource's count stays `@handijitcom/domain-asset`'s. The records
// that hold resources keep them as JSON (`resources`); `scheduling_allocation` is their derived
// index, never synced. A record whose parts are other rows (a calendar's days, a resource's
// hours, a series' sessions, a session's participants) counts the writes of its parts in
// `parts_changes`, so a change of a part moves the record's `version`.

const resource = defineTable({
  name: "scheduling_resource",
  prefix: PREFIX,
  class: "main",
  columns: {
    kind: { type: "text" },
    name: { type: "text" },
    name_sort: { type: "text" },
    code: { type: "text", nullable: true },
    subject_type: { type: "text", nullable: true },
    subject_id: { type: "text", nullable: true },
    skills: { type: "json" },
    status: { type: "text" },
    branch: { type: "text", nullable: true },
    region: { type: "text", nullable: true },
    calendar_id: {
      type: "id",
      nullable: true,
      references: "scheduling_calendar",
    },
    daily_capacity_min: { type: "integer", nullable: true },
    attributes: { type: "json" },
    sort_order: { type: "integer" },
    note: { type: "text", nullable: true },
    parts_changes: { type: "integer" },
  },
  search: ["name", "code"],
  description:
    "A resource (kaynak): a person, an object, a countable resource or a kind the engine registered, with its skills, status, branch, region and calendar.",
});

const availability = defineTable({
  name: "scheduling_availability",
  prefix: PREFIX,
  class: "main",
  columns: {
    resource_id: { type: "id", references: "scheduling_resource" },
    weekday: { type: "integer", nullable: true },
    date: { type: "date", nullable: true },
    starts_at: { type: "time-of-day", nullable: true },
    ends_at: { type: "time-of-day", nullable: true },
    available: { type: "boolean" },
    valid_from: { type: "date", nullable: true },
    valid_to: { type: "date", nullable: true },
    note: { type: "text", nullable: true },
  },
  description:
    "A resource's open hours on a weekday, or a day it keeps other hours or is away (kaynak uygunluğu: staff and classroom hours, a leave).",
});

const calendar = defineTable({
  name: "scheduling_calendar",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text" },
    branch: { type: "text", nullable: true },
    branch_key: { type: "text", businessKey: true },
    hours: { type: "json" },
    observe_holidays: { type: "boolean" },
    half_days: { type: "text" },
    note: { type: "text", nullable: true },
    parts_changes: { type: "integer" },
  },
  description:
    "A working calendar (çalışma takvimi): the weekly hours of the company or a branch and whether public holidays and eves close it.",
});

const calendarException = defineTable({
  name: "scheduling_calendar_exception",
  prefix: PREFIX,
  class: "main",
  columns: {
    calendar_id: { type: "id", references: "scheduling_calendar" },
    date: { type: "date" },
    exception_key: { type: "text", businessKey: true },
    hours: { type: "json" },
    name: { type: "text", nullable: true },
    half_day: { type: "boolean" },
    behavior: { type: "text" },
  },
  description:
    "A day a working calendar keeps other hours, closes or opens on a holiday: a half day, and whether work on it moves on, is left out or is done.",
});

const calendarHours = defineTable({
  name: "scheduling_calendar_hours",
  prefix: PREFIX,
  class: "main",
  columns: {
    calendar_id: { type: "id", references: "scheduling_calendar" },
    valid_to: { type: "date" },
    hours_key: { type: "text", businessKey: true },
    hours: { type: "json" },
  },
  description:
    "The weekly hours a working calendar kept until they were changed, to their last day: a past day is read by the hours of that day.",
});

const appointment = defineTable({
  name: "scheduling_appointment",
  prefix: PREFIX,
  class: "main",
  columns: {
    starts_at: { type: "wall-time" },
    ends_at: { type: "wall-time" },
    status: { type: "text" },
    title: { type: "text", nullable: true },
    account_id: { type: "text", nullable: true },
    subject_type: { type: "text", nullable: true },
    subject_id: { type: "text", nullable: true },
    link_type: { type: "text", nullable: true },
    link_id: { type: "text", nullable: true },
    branch: { type: "text", nullable: true },
    resources: { type: "json" },
    note: { type: "text", nullable: true },
    cancel_reason: { type: "text", nullable: true },
    cancelled_at: { type: "instant", nullable: true },
    override_reason: { type: "text", nullable: true },
    created_by: { type: "text", nullable: true },
  },
  search: ["title", "note"],
  description:
    "An appointment (randevu): local wall-clock start and end over one or more resources (a lift and a mechanic), tied to a work order on intake.",
});

const series = defineTable({
  name: "scheduling_series",
  prefix: PREFIX,
  class: "main",
  columns: {
    rule: { type: "json" },
    until_date: { type: "date" },
    kind: { type: "text" },
    title: { type: "text", nullable: true },
    group_type: { type: "text", nullable: true },
    group_id: { type: "text", nullable: true },
    group_name: { type: "text", nullable: true },
    duration_min: { type: "integer" },
    capacity: { type: "integer", nullable: true },
    branch: { type: "text", nullable: true },
    resources: { type: "json" },
    cancel_window_min: { type: "integer", nullable: true },
    note: { type: "text", nullable: true },
    override_reason: { type: "text", nullable: true },
    parts_changes: { type: "integer" },
  },
  search: ["title", "group_name"],
  description:
    "A recurring series of sessions (a `@handijitcom/recurrence` rule): the sessions are written for its occurrences up to its last day.",
});

const session = defineTable({
  name: "scheduling_session",
  prefix: PREFIX,
  class: "main",
  columns: {
    series_id: {
      type: "id",
      nullable: true,
      references: "scheduling_series",
    },
    occurrence_key: { type: "text", nullable: true, businessKey: true },
    detached: { type: "boolean" },
    kind: { type: "text" },
    title: { type: "text", nullable: true },
    group_type: { type: "text", nullable: true },
    group_id: { type: "text", nullable: true },
    group_name: { type: "text", nullable: true },
    starts_at: { type: "wall-time" },
    duration_min: { type: "integer" },
    capacity: { type: "integer", nullable: true },
    branch: { type: "text", nullable: true },
    resources: { type: "json" },
    status: { type: "text" },
    cancel_window_min: { type: "integer", nullable: true },
    cancel_reason: { type: "text", nullable: true },
    cancelled_at: { type: "instant", nullable: true },
    attendance_closed_at: { type: "instant", nullable: true },
    note: { type: "text", nullable: true },
    override_reason: { type: "text", nullable: true },
    parts_changes: { type: "integer" },
  },
  search: ["title", "group_name"],
  description:
    "A session (seans, ders): a local wall-clock start and a duration over resources, with seats, a cancellation window and a roll call.",
});

const plan = defineTable({
  name: "scheduling_plan",
  prefix: PREFIX,
  class: "main",
  columns: {
    owner_type: { type: "text" },
    owner_id: { type: "text" },
    group_type: { type: "text", nullable: true },
    group_id: { type: "text", nullable: true },
    title: { type: "text", nullable: true },
    starts_at: { type: "wall-time" },
    ends_at: { type: "wall-time" },
    branch: { type: "text", nullable: true },
    resources: { type: "json" },
    note: { type: "text", nullable: true },
    override_reason: { type: "text", nullable: true },
  },
  description:
    "A resource plan entry (kaynak planı): an engine's record (a work order) on resources from a planned start to a planned end, alone or saved with the others of its group (an appointment's steps).",
});

const attendance = defineTable({
  name: "scheduling_attendance",
  prefix: PREFIX,
  class: "main",
  columns: {
    session_id: { type: "id", references: "scheduling_session" },
    contact_id: { type: "text" },
    attendance_key: { type: "text", businessKey: true },
    status: { type: "text" },
    waitlist_no: { type: "integer", nullable: true },
    offered_at: { type: "instant", nullable: true },
    offer_expires_at: { type: "instant", nullable: true },
    marked_at: { type: "instant", nullable: true },
    source: { type: "text" },
    makeup: { type: "boolean" },
    note: { type: "text", nullable: true },
  },
  description:
    "A participant of a session (katılım): seat, waiting list and offer, the roll call's mark and where it came from; one per session and person.",
});

const statusRule = defineTable({
  name: "scheduling_status_rule",
  prefix: PREFIX,
  class: "main",
  columns: {
    status: { type: "text", businessKey: true },
    deducts: { type: "boolean" },
    counts_absence: { type: "boolean" },
    notifies: { type: "boolean" },
    grants_makeup: { type: "boolean" },
    counts_for_pay: { type: "boolean" },
    notify_delay_min: { type: "integer" },
  },
  description:
    "What an attendance status does in this company (durum kuralı): uses a unit, counts as an absence, sends a message, gives a make-up right, counts for pay.",
});

const allocation = defineTable({
  name: "scheduling_allocation",
  prefix: PREFIX,
  class: "derived",
  columns: {
    owner_type: { type: "text" },
    owner_id: { type: "text" },
    resource_id: { type: "text" },
    units: { type: "integer" },
    starts_at: { type: "wall-time" },
    ends_at: { type: "wall-time" },
    branch: { type: "text", nullable: true },
    title: { type: "text", nullable: true },
    group_name: { type: "text", nullable: true },
    status: { type: "text" },
    prep_min: { type: "integer", nullable: true },
  },
  key: ["owner_type", "owner_id", "resource_id"],
  description:
    "The holdings of resources by appointments, sessions and plan entries, rebuilt from them (never synced): what the conflict check and the board read.",
});

/** The module's tables, as `@handijitcom/data`'s registry reads them. */
const SCHEDULING_TABLES = Object.freeze({
  calendar,
  calendarException,
  calendarHours,
  resource,
  availability,
  series,
  session,
  appointment,
  plan,
  attendance,
  statusRule,
  allocation,
  schema: schemaTable(PREFIX),
});

export { SCHEDULING_TABLES };
