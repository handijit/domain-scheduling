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
  CloseResult,
  DayPlacement,
  FirstFree,
  FirstFreeQuery,
  FreeSlot,
  FreeTime,
  HolidayLoad,
  HolidayLoadInput,
  MarkOptions,
  Occupancy,
  OfferSweep,
  PlaceQuery,
  PlanGroupInput,
  PlanInput,
  PlanQuery,
  PlanningConstraint,
  ResourceInput,
  ResourceQuery,
  SeriesInput,
  SeriesOccurrence,
  SeriesResult,
  SessionInput,
  SessionQuery,
  SlotFilter,
  SlotQuery,
  SlotSuggestion,
  StatusRuleInput,
  UnmarkInput,
  WriteOptions,
} from "./inputs";
import type {
  Appointment,
  Attendance,
  AttendanceSource,
  Availability,
  CalendarDay,
  CalendarException,
  Conflict,
  MarkStatus,
  PlanEntry,
  Resource,
  Series,
  Session,
  StatusRule,
  TimeRange,
  WorkingCalendar,
} from "./model";

/**
 * Reads the record a resource points at, for a kind: whether it exists, its name, how many
 * units it has (a countable resource; `@handijitcom/domain-asset`'s count). The engine
 * registers one per kind it uses (`resources.register`).
 */
type ResourceResolver = {
  /** The record types a resource of this kind may point at; empty or missing: any. */
  subjectTypes?: readonly string[];
  /** The record it points at, or null when it is gone. */
  resolve?: (
    subjectType: string,
    subjectId: string
  ) => {
    name?: string;
  } | null;
  /**
   * How many units can be used at once. Required for `countable`. Another kind without it holds
   * one record; with a count above 1 (a wet area for three) it is counted as `countable` is.
   */
  capacity?: (resource: Resource) => number;
};
/** Any service method, as data's dispatcher and client hold them. */
type AnyFunction = (...args: never[]) => unknown;

/** The service. */
type SchedulingApi = {
  resources: {
    /** Registers the resolver of a kind (in-process; not over the bridge). */
    register: (kind: string, resolver: ResourceResolver) => void;
    save: (input: ResourceInput) => Resource;
    get: (id: ResourceId | string) => Resource;
    list: (query?: ResourceQuery) => Resource[];
    remove: (id: ResourceId | string, version: number) => Resource;
    /** Resources by when they come free from `at`, earliest first. */
    firstFree: (query: FirstFreeQuery) => FirstFree[];
    /** Registers a sector planning constraint by name (in-process; not over the bridge). */
    registerConstraint: (name: string, constraint: PlanningConstraint) => void;
    /** The resources that can take a stretch: free, open, in service, past the constraints. */
    candidates: (query: CandidateQuery) => Candidate[];
  };
  availability: {
    save: (input: AvailabilityInput) => Availability;
    list: (query: {
      resourceId: ResourceId | string;
      from?: string;
      to?: string;
    }) => Availability[];
    remove: (id: AvailabilityId | string, version: number) => Availability;
    /** A resource's open hours day by day: its calendar's hours less what it is away. */
    openHours: (query: {
      resourceId: ResourceId | string;
      from: string;
      to: string;
    }) => {
      date: string;
      hours: TimeRange[];
    }[];
    /** The free stretches of resources: open hours less what holds them. */
    freeTimes: (query: {
      resourceIds: readonly (ResourceId | string)[];
      from: string;
      to: string;
      minMinutes?: number;
    }) => FreeTime[];
    /** Marks a resource away for days and lists what it held then. */
    markAway: (input: AwayInput) => AwayResult;
  };
  calendar: {
    save: (input: CalendarInput) => WorkingCalendar;
    get: (id: CalendarId | string) => WorkingCalendar;
    list: () => WorkingCalendar[];
    remove: (id: CalendarId | string, version: number) => WorkingCalendar;
    saveException: (input: CalendarExceptionInput) => CalendarException;
    removeException: (
      id: CalendarExceptionId | string,
      version: number
    ) => CalendarException;
    exceptions: (calendarId: CalendarId | string) => CalendarException[];
    /** The days of a calendar (or a branch's, or the company's) with hours and holidays. */
    days: (query: {
      from: string;
      to: string;
      calendarId?: CalendarId | string;
      branch?: string | null;
    }) => CalendarDay[];
    /** Writes a year's public holidays (`@handijitcom/tr-codes`) as the calendar's exceptions. */
    loadHolidays: (input: HolidayLoadInput) => HolidayLoad;
    /** Where work that falls on a day goes: the day, the next open day, or nowhere. */
    place: (query: PlaceQuery) => DayPlacement;
  };
  appointments: {
    save: (input: AppointmentInput, options?: WriteOptions) => Appointment;
    get: (id: AppointmentId | string) => Appointment;
    list: (query?: AppointmentQuery) => Appointment[];
    setStatus: (
      id: AppointmentId | string,
      version: number,
      status: "booked" | "arrived" | "done" | "no_show"
    ) => Appointment;
    /** Ties it to the record it became on intake (a work order); `arrived` unless told not. */
    link: (
      id: AppointmentId | string,
      version: number,
      link: {
        type: string;
        id: string;
      },
      options?: {
        arrive?: boolean;
      }
    ) => Appointment;
    /** Cancels it, with why when the user says it; it stays in the lists. */
    cancel: (id: AppointmentId | string, reason?: string) => Appointment;
    /**
     * Takes a cancellation back, on a past day too: booked again, its hours and resources held.
     * Hours given away meanwhile are refused as `save` refuses them (`override` lets it through).
     */
    reopen: (
      id: AppointmentId | string,
      version: number,
      options?: WriteOptions
    ) => Appointment;
    /** Deletes one entered by mistake, whatever its status; its hours are free again. */
    remove: (id: AppointmentId | string, version: number) => Appointment;
    /** The conflicts it would meet, without writing. */
    check: (input: AppointmentInput) => Conflict[];
  };
  sessions: {
    save: (input: SessionInput, options?: WriteOptions) => Session;
    get: (id: SessionId | string) => Session;
    list: (query?: SessionQuery) => Session[];
    cancel: (id: SessionId | string, reason: string) => Session;
    /**
     * Takes a cancellation back, on a past day too: planned again (done, had its roll call been
     * closed), its participants as they were. Conflicts are refused as `save` refuses them.
     */
    reopen: (
      id: SessionId | string,
      version: number,
      options?: WriteOptions
    ) => Session;
    remove: (id: SessionId | string, version: number) => Session;
    check: (input: SessionInput) => Conflict[];
    previewSeries: (
      series: SeriesInput,
      range?: {
        from?: string;
        to?: string;
      }
    ) => SeriesOccurrence[];
    saveSeries: (series: SeriesInput, options?: WriteOptions) => SeriesResult;
    getSeries: (id: SeriesId | string) => Series;
    listSeries: () => Series[];
    /** Adds session kinds (in-process); from then on a session of another kind is refused. */
    registerKinds: (kinds: readonly string[]) => void;
    /** The session kinds a screen offers: the module's and the registered ones. */
    kinds: () => string[];
  };
  plan: {
    save: (input: PlanInput, options?: WriteOptions) => PlanEntry;
    /** Writes a group's entries together, all or none; its own old entries never conflict. */
    saveGroup: (input: PlanGroupInput, options?: WriteOptions) => PlanEntry[];
    get: (id: PlanEntryId | string) => PlanEntry;
    list: (query?: PlanQuery) => PlanEntry[];
    remove: (id: PlanEntryId | string, version: number) => PlanEntry;
    check: (input: PlanInput) => Conflict[];
    /** The calendar board: resources and what holds them in a stretch. */
    board: (query: {
      from: string;
      to: string;
      resourceIds?: readonly (ResourceId | string)[];
      branch?: string | null;
      kind?: string;
    }) => Board;
  };
  slots: {
    /** When steps can be booked: every resource they need free, open and suitable together. */
    suggest: (query: SlotQuery) => SlotSuggestion[];
  };
  attendance: {
    /** Marks a participant (present, absent, late, excused, sick); adds them when missing. */
    mark: (
      sessionId: SessionId | string,
      contactId: string,
      status: MarkStatus,
      source: AttendanceSource,
      options?: MarkOptions
    ) => Attendance;
    /**
     * Takes one mark back: the participant is as before it, the row gone when the mark added it.
     * A row changed since the mark is refused, and so is leaving a closed roll call unmarked.
     */
    unmark: (
      sessionId: SessionId | string,
      contactId: string,
      input: UnmarkInput
    ) => Attendance | null;
    /** Closes the roll call: the session is held; the event carries every mark and its rule. */
    close: (sessionId: SessionId | string) => CloseResult;
    /**
     * Opens a closed roll call again: the session is planned, its marks stay as they are. Refused
     * for one not closed (`attendanceNotClosed`) and for a cancelled session.
     */
    reopen: (sessionId: SessionId | string) => Session;
    list: (sessionId: SessionId | string) => Attendance[];
    history: (query: { contactId: string; from?: string; to?: string }) => {
      attendance: Attendance;
      session: Session;
    }[];
    /**
     * Takes a seat, or a place on the waiting list when the session is full. With `overCapacity`
     * the seat is given though it is full, also to one on the waiting list.
     */
    enroll: (
      sessionId: SessionId | string,
      contactId: string,
      options?: {
        makeup?: boolean;
        source?: AttendanceSource;
        note?: string | null;
        overCapacity?: boolean;
      }
    ) => Attendance;
    /** A participant's cancellation: on time or late by the window; the seat goes to an offer. */
    cancel: (sessionId: SessionId | string, contactId: string) => Attendance;
    acceptOffer: (
      sessionId: SessionId | string,
      contactId: string
    ) => Attendance;
    /** Offers that ran out pass to the next on the waiting list. */
    expireOffers: () => OfferSweep;
  };
  statusRules: {
    save: (input: StatusRuleInput) => StatusRule;
    list: () => StatusRule[];
  };
  /** Sessions with seats left in a stretch (make-up lessons). */
  freeSlots: (query: {
    filter?: SlotFilter;
    from: string;
    to: string;
  }) => FreeSlot[];
  /** A resource's use over a stretch. */
  occupancy: (query: {
    resource: ResourceId | string;
    from: string;
    to: string;
  }) => Occupancy;
  /** Rebuilds the derived holdings from the records (after a sync package is applied). */
  rebuild: () => {
    allocations: number;
  };
};
/** Methods that cross the data process's bridge, by their dotted names. */
type SchedulingMethod =
  | "resources.save"
  | "resources.get"
  | "resources.list"
  | "resources.remove"
  | "resources.firstFree"
  | "resources.candidates"
  | "availability.save"
  | "availability.list"
  | "availability.remove"
  | "availability.openHours"
  | "availability.freeTimes"
  | "availability.markAway"
  | "calendar.save"
  | "calendar.get"
  | "calendar.list"
  | "calendar.remove"
  | "calendar.saveException"
  | "calendar.removeException"
  | "calendar.exceptions"
  | "calendar.days"
  | "calendar.loadHolidays"
  | "calendar.place"
  | "appointments.save"
  | "appointments.get"
  | "appointments.list"
  | "appointments.setStatus"
  | "appointments.link"
  | "appointments.cancel"
  | "appointments.reopen"
  | "appointments.remove"
  | "appointments.check"
  | "sessions.save"
  | "sessions.get"
  | "sessions.list"
  | "sessions.cancel"
  | "sessions.reopen"
  | "sessions.remove"
  | "sessions.check"
  | "sessions.previewSeries"
  | "sessions.saveSeries"
  | "sessions.getSeries"
  | "sessions.listSeries"
  | "sessions.kinds"
  | "plan.save"
  | "plan.get"
  | "plan.list"
  | "plan.remove"
  | "plan.check"
  | "plan.board"
  | "plan.saveGroup"
  | "slots.suggest"
  | "attendance.mark"
  | "attendance.unmark"
  | "attendance.close"
  | "attendance.reopen"
  | "attendance.list"
  | "attendance.history"
  | "attendance.enroll"
  | "attendance.cancel"
  | "attendance.acceptOffer"
  | "attendance.expireOffers"
  | "statusRules.save"
  | "statusRules.list"
  | "freeSlots"
  | "occupancy"
  | "rebuild";
/** Promises of what a function answers. */
type Remote<F> = F extends (...args: infer Args) => infer Result
  ? (...args: Args) => Promise<Result>
  : never;
/**
 * The service as a screen reaches it across a process: the same groups, every method a promise;
 * the registrations (`resources.register`, `resources.registerConstraint`,
 * `sessions.registerKinds`) and the in-process filters stay in the data process.
 */
type SchedulingClient = {
  [
    Group in Exclude<keyof SchedulingApi, "freeSlots" | "occupancy" | "rebuild">
  ]: {
    [
      Method in Exclude<
        keyof SchedulingApi[Group],
        "register" | "registerConstraint" | "registerKinds"
      >
    ]: Remote<SchedulingApi[Group][Method]>;
  };
} & {
  freeSlots: Remote<SchedulingApi["freeSlots"]>;
  occupancy: Remote<SchedulingApi["occupancy"]>;
  rebuild: Remote<SchedulingApi["rebuild"]>;
};
export type {
  AnyFunction,
  ResourceResolver,
  SchedulingApi,
  SchedulingClient,
  SchedulingMethod,
};
