import type {
  AppointmentId,
  AvailabilityId,
  CalendarExceptionId,
  CalendarId,
  PlanEntryId,
  ResourceId,
  SeriesId,
  SessionId,
} from "./ids";
import type {
  Allocation,
  Attendance,
  AppointmentStatus,
  AttendanceStatus,
  Availability,
  CalendarException,
  Conflict,
  HalfDayRule,
  HolidayBehavior,
  Resource,
  ResourceStatus,
  ResourceUse,
  Series,
  Session,
  SessionStatus,
  StatusFlags,
  StatusRule,
  Stretch,
  TimeRange,
  WeekHours,
} from "./model";

// What the service takes and gives besides its records: inputs, queries and results.

/** A resource a record holds; `quantity` only for a countable resource (default 1). */
type ResourceUseInput = {
  resourceId: ResourceId | string;
  quantity?: number;
  /** The minutes it stays taken after the record ends (hazırlık payı); default 0. */
  prepMin?: number;
};
/** Writing a resource: a new one without `id`, a change with `id` and `version`. */
type ResourceInput = {
  id?: ResourceId | string;
  version?: number;
  kind: string;
  name: string;
  code?: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  skills?: readonly string[];
  status?: ResourceStatus;
  branch?: string | null;
  region?: string | null;
  calendarId?: CalendarId | string | null;
  dailyCapacityMin?: number | null;
  attributes?: Readonly<Record<string, unknown>>;
  sortOrder?: number;
  note?: string | null;
};
/** Reading resources. */
type ResourceQuery = {
  kind?: string;
  status?: ResourceStatus;
  branch?: string | null;
  /** The record the resource is (`employee.staff` and its id). */
  subjectType?: string;
  subjectId?: string;
  /** Resources with every one of these skills. */
  skills?: readonly string[];
  /** Folded text search over the name and the code. */
  search?: string;
};
/** Writing an availability row. */
type AvailabilityInput = {
  id?: AvailabilityId | string;
  version?: number;
  resourceId: ResourceId | string;
  weekday?: number | null;
  date?: string | null;
  start?: string | null;
  end?: string | null;
  available?: boolean;
  validFrom?: string | null;
  validTo?: string | null;
  note?: string | null;
};
/** Writing a working calendar. */
type CalendarInput = {
  id?: CalendarId | string;
  version?: number;
  name: string;
  branch?: string | null;
  /**
   * A calendar only the resources that name it keep (a cage open day and night); it takes no
   * branch. Default false: the branch's, or the company's.
   */
  forResources?: boolean;
  hours: WeekHours;
  observeHolidays?: boolean;
  halfDays?: HalfDayRule;
  note?: string | null;
};
/** Writing a calendar's day. */
type CalendarExceptionInput = {
  id?: CalendarExceptionId | string;
  version?: number;
  calendarId: CalendarId | string;
  date: string;
  hours: readonly TimeRange[];
  name?: string | null;
  /** A half day; default false. */
  halfDay?: boolean;
  /** What work that falls on the day does; default `shift`. */
  behavior?: HolidayBehavior;
};
/** Loading a year's public holidays into a calendar (resmî tatil takvimi içe aktarma). */
type HolidayLoadInput = {
  calendarId: CalendarId | string;
  year: number;
  /** The behavior of a closed holiday; default `shift`. */
  behavior?: HolidayBehavior;
};
/** What loading the holidays did. */
type HolidayLoad = {
  created: CalendarException[];
  /** The holidays left alone: the day already has an exception. */
  skipped: string[];
};
/** Asking where work that falls on a day goes. */
type PlaceQuery = {
  date: string;
  calendarId?: CalendarId | string;
  branch?: string | null;
  /** The behavior of a closed day no exception set (a weekend, a plain holiday); default shift. */
  fallback?: HolidayBehavior;
};
/** Where work that falls on a day goes. */
type DayPlacement = {
  /** The day it is done; null: left out, or no open day within the longest stretch. */
  date: string | null;
  /** Whether it moved off the day asked. */
  moved: boolean;
  /** The behavior applied; null when the day is open. */
  behavior: HolidayBehavior | null;
};
/** A write that may override a conflict, with the reason the journal keeps. */
type WriteOptions = {
  override?: {
    reason: string;
  };
  /**
   * The questions the user answered yes: the `details.accept` of a refusal sent back with the same
   * input (`"past_day"`, asked with the service's `ask.pastDay`).
   */
  accept?: readonly string[];
};
/** Writing an appointment. */
type AppointmentInput = {
  id?: AppointmentId | string;
  version?: number;
  startsAt: string;
  endsAt: string;
  /** What it holds: at least one, unless `heldByPlan` or `unassigned`. */
  resources: readonly ResourceUseInput[];
  /**
   * Nobody was chosen for it yet, so it may name no resource; one is given by a later save. Not
   * kept: every save or check without a resource says so. Default false.
   */
  unassigned?: boolean;
  /**
   * Its steps in the plan hold the resources (`plan.saveGroup`), so it may name none itself. Not
   * kept: every save or check of such an appointment says so. Default false.
   */
  heldByPlan?: boolean;
  title?: string | null;
  /** The customer's account (`party.account`), or null. */
  accountId?: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  branch?: string | null;
  note?: string | null;
};
/** Reading appointments. */
type AppointmentQuery = {
  from?: string;
  to?: string;
  resourceId?: ResourceId | string;
  accountId?: string;
  subjectType?: string;
  subjectId?: string;
  status?: AppointmentStatus;
  branch?: string | null;
};
/** What a session is made of: the same for a session and a series. */
type SessionFieldsInput = {
  kind: string;
  title?: string | null;
  groupType?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  durationMin: number;
  capacity?: number | null;
  branch?: string | null;
  resources: readonly ResourceUseInput[];
  cancelWindowMin?: number | null;
  note?: string | null;
};
/** Writing a session. */
type SessionInput = SessionFieldsInput & {
  id?: SessionId | string;
  version?: number;
  startsAt: string;
};
/** Writing a series: a `@handijitcom/recurrence` calendar rule with a `time`, up to `until`. */
type SeriesInput = SessionFieldsInput & {
  id?: SeriesId | string;
  version?: number;
  rule: Readonly<Record<string, unknown>>;
  /** The last day to write sessions for; default the rule's end date. */
  until?: string | null;
};
/** One occurrence of a series as a preview shows it. */
type SeriesOccurrence = {
  key: string;
  startsAt: string;
  endsAt: string;
  /** The session written for it, if any. */
  sessionId: SessionId | null;
  conflicts: Conflict[];
};
/** What saving a series did. */
type SeriesResult = {
  series: Series;
  created: Session[];
  updated: Session[];
  /** Sessions taken away: their occurrences left the rule. */
  removed: SessionId[];
  /** Sessions left as they were: detached, held, cancelled or with participants. */
  kept: SessionId[];
};
/** Reading sessions. */
type SessionQuery = {
  from?: string;
  to?: string;
  resourceId?: ResourceId | string;
  groupType?: string;
  groupId?: string;
  seriesId?: SeriesId | string;
  kind?: string;
  status?: SessionStatus;
  branch?: string | null;
};
/** Marking a resource away for days (izin, gelemedi), whole days or the same hours each day. */
type AwayInput = {
  resourceId: ResourceId | string;
  from: string;
  to: string;
  start?: string | null;
  end?: string | null;
  note?: string | null;
};
/** What marking a resource away wrote, and the records it held then (to re-staff). */
type AwayResult = {
  rows: Availability[];
  affected: Allocation[];
};
/** The record a candidate is asked for, as the sector constraints see it. */
type CandidateRecord = {
  kind?: string | null;
  groupType?: string | null;
  groupId?: string | null;
  capacity?: number | null;
};
/** Asking which resources can take a stretch (a substitute, another technician, a re-plan). */
type CandidateQuery = {
  startsAt: string;
  endsAt: string;
  kind?: string;
  skills?: readonly string[];
  branch?: string | null;
  /** Resources of this region or of every region (`region` null). */
  region?: string | null;
  resourceIds?: readonly (ResourceId | string)[];
  /** Units needed of a countable resource; default 1. */
  quantity?: number;
  /** The minutes it must stay free after the stretch; default 0. */
  prepMin?: number;
  /** The record being moved or re-staffed: its own holdings do not count. */
  owner?: {
    type: string;
    id: string;
  };
  record?: CandidateRecord;
  /** Also list the resources that cannot take it, with their conflicts. */
  all?: boolean;
};
/** A resource and whether it can take the stretch. */
type Candidate = {
  resource: Resource;
  fits: boolean;
  conflicts: Conflict[];
};
/** What a sector constraint is asked about: a record on its resources, or a candidate. */
type ConstraintSubject = {
  record: "appointment" | "session" | "series" | "plan" | "candidate";
  /** The record's id when it exists. */
  id: string | null;
  /** A session's kind; null otherwise. */
  kind: string | null;
  startsAt: string;
  endsAt: string;
  branch: string | null;
  groupType: string | null;
  groupId: string | null;
  /** A session's seats; null otherwise. */
  capacity: number | null;
  resources: readonly {
    resource: Resource;
    quantity: number;
  }[];
};
/** A resource a constraint finds unsuitable, and why (a Turkish sentence). */
type ConstraintFinding = {
  resourceId: string;
  reason: string;
};
/**
 * A sector package's planning rule (sektör planlama kısıtı: a room without the instrument, more
 * pupils than apparatus). Pure; it names the unsuitable resources. Candidates leave them out;
 * a write meets them as `constraint` conflicts, refused unless overridden with a reason.
 */
type PlanningConstraint = (
  subject: ConstraintSubject
) => readonly ConstraintFinding[] | null | undefined | void;
/** Writing a resource plan entry for an engine's record. */
type PlanInput = {
  id?: PlanEntryId | string;
  version?: number;
  ownerType: string;
  ownerId: string;
  title?: string | null;
  startsAt: string;
  endsAt: string;
  resources: readonly ResourceUseInput[];
  branch?: string | null;
  note?: string | null;
};
/** A record of the engine: its polymorphic type and its id. */
type RecordRef = {
  type: string;
  id: string;
};
/**
 * Writing the entries of a group together (an appointment's steps): the group holds exactly these
 * afterwards. An entry without `id` takes the place of the group's entry of the same owner, or is
 * new; the group's entries not given go; no entries clears the group. An entry may hold no
 * resource (a waiting step), which keeps its time in the plan.
 */
type PlanGroupInput = {
  /** The record the entries belong to (`salon.appointment`). */
  group: RecordRef;
  entries: readonly PlanInput[];
};
/** Reading plan entries. */
type PlanQuery = {
  ownerType?: string;
  ownerId?: string;
  groupType?: string;
  groupId?: string;
  resourceId?: ResourceId | string;
  from?: string;
  to?: string;
};
/** Options of a mark. */
type MarkOptions = {
  note?: string | null;
  makeup?: boolean;
};
/** What a participant was before a mark: the row `attendance.list` gave then. */
type MarkBefore = Pick<
  Attendance,
  | "makeup"
  | "markedAt"
  | "note"
  | "offerExpiresAt"
  | "offeredAt"
  | "source"
  | "status"
  | "waitlistNo"
>;
/** Which mark `attendance.unmark` takes back, and to what. */
type UnmarkInput = {
  /** The `version` the mark gave the row: one changed since is refused (`VERSION_CONFLICT`). */
  version: number;
  /** Null: the participant had no row before the mark. */
  previous: MarkBefore | null;
};
/**
 * A resource a step needs: any one that fits every filter given (at least one of `resourceIds`,
 * `kind` and `skills`). Two assistants are two needs.
 */
type SlotNeed = {
  /** The resources to choose from. */
  resourceIds?: readonly (ResourceId | string)[];
  kind?: string;
  /** Every one of these skills. */
  skills?: readonly string[];
  /** Units of a countable resource; default 1. */
  quantity?: number;
  /** The minutes it stays taken after the step; default 0. */
  prepMin?: number;
  /** A name shared by needs of several steps that one resource must serve (the same chair). */
  as?: string;
};
/** A step of what is being booked; the steps follow one another without a gap. */
type SlotStep = {
  minutes: number;
  /** What it holds; none for a waiting step that frees everyone. */
  needs: readonly SlotNeed[];
  /** Whether the customer must be there (see `customerBusy`); default true. */
  holdsCustomer?: boolean;
};
/** Asking when steps can be booked, every resource they need free together. */
type SlotQuery = {
  steps: readonly SlotStep[];
  /** The days (both included) or wall times the steps lie within, `MAX_SLOT_DAYS` at most. */
  from: string;
  to: string;
  /** Minutes between the starting times tried, a divisor of a day; default 5. */
  gridMin?: number;
  /** How many starting times to give; default 10, at most `MAX_SLOTS`. */
  limit?: number;
  branch?: string | null;
  /** Resources to choose first (the customer's usual one); times with them come first. */
  preferred?: readonly (ResourceId | string)[];
  /** Preparation by resource id, when it is the resource's own; the longer of it and the need's. */
  resourcePrepMin?: Readonly<Record<string, number>>;
  /** Stretches in which the customer is taken already. */
  customerBusy?: readonly Stretch[];
  /** The group being moved (`plan.saveGroup`): its own entries do not count. */
  group?: RecordRef;
  /** The record being moved (`scheduling.appointment`): its own holdings do not count. */
  owner?: RecordRef;
  /** The record it is for, as the sector constraints see it. */
  record?: CandidateRecord;
};
/** A starting time that fits, with the resources chosen, ready for `plan.saveGroup`. */
type SlotSuggestion = Stretch & {
  /** Whether a preferred resource is among the chosen ones. */
  preferred: boolean;
  /** Each step's stretch, and what serves its needs in their order. */
  steps: (Stretch & { resources: ResourceUse[] })[];
};
/** What closing a roll call reported. */
type CloseResult = {
  session: Session;
  attendance: (Attendance & {
    rule: StatusRule;
  })[];
};
/** Writing a status rule. */
type StatusRuleInput = Partial<StatusFlags> & {
  status: AttendanceStatus;
  /** The stored rule's version, when there is one. */
  version?: number;
};
/** What an offer sweep did. */
type OfferSweep = {
  expired: Attendance[];
  offered: Attendance[];
};
/** A session with seats left (a make-up lesson). */
type FreeSlot = {
  session: Session;
  seatsLeft: number | null;
};
/** Choosing sessions for `freeSlots`. */
type SlotFilter = {
  kind?: string;
  groupType?: string;
  groupIds?: readonly string[];
  branch?: string | null;
  resourceId?: ResourceId | string;
  exclude?: readonly (SessionId | string)[];
  /** Seats needed; default 1. */
  seats?: number;
  /** The engine's own test (a level); in-process only. */
  match?: (session: Session) => boolean;
};
/** A free stretch of a resource. */
type FreeTime = {
  resourceId: ResourceId;
  startsAt: string;
  endsAt: string;
};
/** A resource and when it comes free. */
type FirstFree = {
  resource: Resource;
  freeAt: string;
  /** What holds it at the time asked, until `freeAt`; null when it is free then. */
  busyUntil: string | null;
};
/** Asking which resource comes free first. */
type FirstFreeQuery = {
  /** The wall time from which to look. */
  at: string;
  kind?: string;
  skills?: readonly string[];
  branch?: string | null;
  /** How long it must stay free; default 1 minute. */
  durationMin?: number;
  /** Units needed of a countable resource; default 1. */
  quantity?: number;
  /** The status filter (default: in service); in-process only. */
  filter?: (resource: Resource) => boolean;
};
/** A resource's use over a stretch. */
type Occupancy = {
  resourceId: ResourceId;
  items: Allocation[];
  /** Minutes held (by units, for a countable resource) inside the stretch. */
  bookedMin: number;
  /** Minutes the resource is open inside the stretch (calendar and availability). */
  openMin: number;
  /** The most units in use at once, and how many it has. */
  peak: number;
  capacity: number;
};
/** The calendar board: resources and what holds them in a stretch. */
type Board = {
  resources: Resource[];
  items: Allocation[];
};

export type {
  AppointmentInput,
  AppointmentQuery,
  AvailabilityInput,
  AwayInput,
  AwayResult,
  Board,
  CalendarExceptionInput,
  CalendarInput,
  Candidate,
  CandidateQuery,
  CandidateRecord,
  CloseResult,
  ConstraintFinding,
  ConstraintSubject,
  DayPlacement,
  FirstFree,
  FirstFreeQuery,
  FreeSlot,
  FreeTime,
  HolidayLoad,
  HolidayLoadInput,
  MarkBefore,
  MarkOptions,
  Occupancy,
  OfferSweep,
  PlaceQuery,
  PlanGroupInput,
  PlanInput,
  PlanQuery,
  PlanningConstraint,
  RecordRef,
  ResourceInput,
  ResourceQuery,
  ResourceUseInput,
  SeriesInput,
  SeriesOccurrence,
  SeriesResult,
  SessionFieldsInput,
  SessionInput,
  SessionQuery,
  SlotFilter,
  SlotNeed,
  SlotQuery,
  SlotStep,
  SlotSuggestion,
  StatusRuleInput,
  UnmarkInput,
  WriteOptions,
};
