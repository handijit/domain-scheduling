import { newId } from "@handijitcom/data";
import type { JsonValue, Row } from "@handijitcom/data";
import { createStore, readCompany } from "@handijitcom/data/sqlite";
import type {
  DataContext,
  SqlStatement,
  SqlValue,
  Store,
} from "@handijitcom/data/sqlite";
import {
  addMinutes,
  availabilityOn,
  calendarDay,
  commonHours,
  conflictMessage,
  DEFAULT_OFFERS,
  endOf,
  hasErrors,
  instantOfWall,
  mergeSchedulingTexts,
  OVERRIDE_EVENT,
  peakUsage,
  RESOURCE_KINDS,
  SchedulingError,
  SESSION_KINDS,
  schedulingError,
  startOf,
  uncovered,
  validateRange,
  wallOfInstant,
} from "@handijitcom/domain-scheduling";
import type {
  Allocation,
  Attendance,
  AttendanceSource,
  AttendanceStatus,
  CalendarDay,
  Conflict,
  ConflictItem,
  ConstraintSubject,
  FieldErrors,
  HolidayBehavior,
  HolidayInfo,
  OfferRule,
  PlanningConstraint,
  Resource,
  ResourceId,
  ResourceResolver,
  ResourceUse,
  ResourceUseInput,
  SchedulingTextOverrides,
  SchedulingTexts,
  Session,
  StatusRule,
  Stretch,
  TimeRange,
  WeekHours,
  WorkingCalendar,
  WriteOptions,
} from "@handijitcom/domain-scheduling";
import { occurrencesBetween } from "@handijitcom/recurrence";
import { formatDateTr } from "@handijitcom/tr";
import { HOLIDAY_COVERAGE, holidaysOn } from "@handijitcom/tr-codes";

import { HOLDING_LENGTH_SQL } from "./schema";
import { toAllocation, toCalendar, toResource } from "./rows";
import { SCHEDULING_TABLES } from "./tables";

/** The events the service raises inside its writes, for the engine's hooks. */
type SchedulingEvent =
  | {
      type: "scheduling.attendance.marked";
      sessionId: string;
      contactId: string;
      attendanceId: string;
      status: AttendanceStatus;
      /** The status before; null for a participant added by this mark. */
      previousStatus: AttendanceStatus | null;
      source: AttendanceSource;
      rule: StatusRule;
      previousRule: StatusRule | null;
    }
  | {
      /** A mark taken back from one who had no row before it; any other raises `marked`. */
      type: "scheduling.attendance.unmarked";
      sessionId: string;
      contactId: string;
      attendanceId: string;
      previousStatus: AttendanceStatus;
      previousRule: StatusRule;
    }
  | {
      type: "scheduling.attendance.closed";
      sessionId: string;
      attendance: {
        attendanceId: string;
        contactId: string;
        status: AttendanceStatus;
        rule: StatusRule;
      }[];
    }
  | { type: "scheduling.attendance.reopened"; sessionId: string }
  | {
      type: "scheduling.attendance.offered";
      sessionId: string;
      contactId: string;
      attendanceId: string;
      expiresAt: string;
    }
  | {
      type: "scheduling.session.cancelled";
      sessionId: string;
      reason: string;
      contactIds: string[];
    }
  | {
      type: "scheduling.session.reopened";
      sessionId: string;
      contactIds: string[];
    }
  | { type: "scheduling.appointment.saved"; appointmentId: string }
  | {
      type: "scheduling.appointment.cancelled";
      appointmentId: string;
      /** Why, or "" when nobody said. */
      reason: string;
    }
  | { type: "scheduling.appointment.reopened"; appointmentId: string }
  | { type: "scheduling.appointment.removed"; appointmentId: string };

/** What a write guard is asked about: a record about to be written, before and after. */
type GuardEvent = {
  record: "appointment" | "session" | "series" | "plan" | "attendance";
  op: "insert" | "update" | "delete" | "cancel" | "close" | "reopen";
  /** The record as it will be (camelCase); for a series, the series. */
  value: Readonly<Record<string, unknown>>;
  /** The record as it was; null for an insert. */
  previous: Readonly<Record<string, unknown>> | null;
  /** The session a participant's write is about. */
  session: Session | null;
};

/**
 * Refuses a write (a closed period: a closed term's groups, lessons and roll
 * calls) by returning the sentence to show; returning nothing lets it through. A throw passes
 * through as it is.
 */
type WriteGuard = (event: GuardEvent) => string | null | undefined | void;

/** The public holidays of a day, as the working calendar reads them. */
type HolidayPort = {
  holidaysOn: (date: string) => readonly HolidayInfo[];
  /** The days the calendar covers; outside them a calendar that observes holidays refuses. */
  coverage: { from: string; to: string };
};

/** The recurrence rules the series read (`@handijitcom/recurrence`'s functions). */
type RecurrencePort = { occurrencesBetween: typeof occurrencesBetween };

/** Who may see a record: the user's scope (an `access` unit) and a branch's name. */
type ScopePort = {
  /** Whether the signed-in user sees a branch's records; default every branch. */
  visible?: (branch: string | null) => boolean;
  /** The branch's name to show; default the branch as stored. */
  branchName?: (branch: string | null) => string | null;
};

/** Options of `createSchedulingService`. */
type SchedulingServiceOptions = {
  /** The recurrence rules; default `@handijitcom/recurrence`. */
  recurrence?: RecurrencePort;
  /** The public holidays; default `@handijitcom/tr-codes`' calendar. */
  holidays?: HolidayPort;
  /** The resolvers of resource kinds, as `resources.register` takes them. */
  resources?: Readonly<Record<string, ResourceResolver>>;
  /** Sector planning constraints by name, as `resources.registerConstraint` takes them. */
  constraints?: Readonly<Record<string, PlanningConstraint>>;
  /**
   * Session kinds beyond the module's, as `sessions.registerKinds` takes them; given (even
   * empty), a session of a kind not listed is refused.
   */
  sessionKinds?: readonly string[];
  /** The record-based closed-period lock. */
  writeGuard?: WriteGuard;
  /** Told of every event inside its write's transaction (engine-kit's `events.emit` fits). */
  onEvent?: (event: SchedulingEvent) => void;
  /** The user's scope, for the minimal view of a conflict outside it (scope rule). */
  scope?: ScopePort;
  /** The resources the first-free query offers by default: those in service. */
  statusFilter?: (resource: Resource) => boolean;
  /**
   * The seats a session's participants take (a group's members are the engine's); default the
   * participants whose status holds a seat.
   */
  seats?: (session: Session, attendance: readonly Attendance[]) => number;
  /** The cancellation window when a session has none, in minutes; default none (on time). */
  cancelWindowMin?: number | null;
  /** The waiting list's offer timeouts; default 60 minutes, 15 within 180 minutes. */
  offers?: Partial<OfferRule>;
  /**
   * The questions asked before a write (`WriteOptions.accept`): `pastDay`, when an appointment or a
   * plan entry is put on a day before today. Default none.
   */
  ask?: { readonly pastDay?: boolean };
  /** The company's time zone; default the data file's (`data_company`), else Istanbul. */
  timeZone?: string;
  /** The program's words over `SCHEDULING_TEXTS`. */
  texts?: SchedulingTextOverrides;
};

/** A data context, or an engine context that carries one and its event bus (engine-kit). */
type SchedulingHost =
  | DataContext
  | { data: DataContext; events?: { emit: (event: SchedulingEvent) => void } };

/** The record stores of the module's synced tables. */
type SchedulingStores = Readonly<
  Record<
    Exclude<keyof typeof SCHEDULING_TABLES, "schema" | "allocation">,
    Store
  >
>;

/** A resource a record holds, read and checked. */
type HeldResource = { use: ResourceUse; resource: Resource; capacity: number };

/** What a record holds, for the derived index. */
type Holdings = {
  resources: readonly ResourceUse[];
  startsAt: string;
  endsAt: string;
  branch: string | null;
  title: string | null;
  groupName: string | null;
  status: string;
};

/** A use of a resource as a record keeps it: its preparation only when there is one. */
const useOf = (
  resourceId: ResourceId,
  quantity: number,
  prepMin = 0
): ResourceUse => ({
  resourceId,
  quantity,
  ...(prepMin > 0 ? { prepMin } : {}),
});

/** The holdings of a record, one a resource: its stretch, and the resource's preparation after. */
const allocationsOf = (
  ownerType: string,
  ownerId: string,
  { resources, endsAt, ...rest }: Holdings
): Allocation[] =>
  resources.map(({ prepMin, ...use }) => ({
    ownerType,
    ownerId,
    ...use,
    ...rest,
    endsAt: prepMin === undefined ? endsAt : addMinutes(endsAt, prepMin),
    ...(prepMin === undefined ? {} : { prepMin }),
  }));

/** What the sector constraints are told of a record, beside its stretch and resources. */
type CheckSubject = Omit<
  ConstraintSubject,
  "startsAt" | "endsAt" | "resources"
>;

/** A conflict check: a record's stretch on its resources. */
type CheckRequest = {
  ownerType: string;
  ownerId: string | null;
  stretch: Stretch;
  held: readonly HeldResource[];
  /** Holdings not written yet (the other sessions of a series being saved). */
  pending?: readonly Allocation[];
  /** Records whose written holdings are being replaced (the sessions of a series being saved). */
  replacing?: ReadonlySet<string>;
  /** The record, for the sector constraints. */
  subject: CheckSubject;
};

const COUNTABLE = "countable";
const BUILT_IN_KINDS: readonly string[] = RESOURCE_KINDS;
/** A kind's name: lower snake case, as a value list holds it. */
const KIND = /^[a-z][a-z0-9_]{0,39}$/;
const DEFAULT_ZONE = "Europe/Istanbul";

/** A day `YYYY-MM-DD` as a user reads it, `DD.MM.YYYY` (`@handijitcom/tr`). */
const dayTr = (date: string): string =>
  formatDateTr(Date.parse(`${date}T00:00:00Z`));

/** The records whose parts are other rows: their part writes move their `version`. */
type PartsOwner = "calendar" | "resource" | "series" | "session";

/** What the parts of the service share. */
type Context = ReturnType<typeof createContext>;

/**
 * The shared part of the service over the host's data context: the record stores, the texts,
 * the hooks, the clock in the company's zone, the resource kinds, the working calendar, the
 * derived holdings and the conflict check. Its shape is what it returns (`Context`).
 */
const createContext = (
  host: SchedulingHost,
  options: SchedulingServiceOptions
  // eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- see Context
) => {
  const engine = "data" in host ? host : null;
  const data: DataContext =
    engine === null ? (host as DataContext) : engine.data;
  const emitter = options.onEvent ?? engine?.events?.emit.bind(engine.events);
  const texts: SchedulingTexts = mergeSchedulingTexts(options.texts);
  const holidays: HolidayPort = options.holidays ?? {
    holidaysOn: (date) =>
      holidaysOn(date).map(({ name, halfDay }) => ({ name, halfDay })),
    coverage: HOLIDAY_COVERAGE,
  };
  const recurrence: RecurrencePort = options.recurrence ?? {
    occurrencesBetween,
  };
  const offers: OfferRule = { ...DEFAULT_OFFERS, ...options.offers };
  const resolvers = new Map<string, ResourceResolver>(
    BUILT_IN_KINDS.filter((kind) => kind !== COUNTABLE).map((kind) => [
      kind,
      {},
    ])
  );
  for (const [kind, resolver] of Object.entries(options.resources ?? {}))
    resolvers.set(kind, resolver);
  const constraints = new Map<string, PlanningConstraint>(
    Object.entries(options.constraints ?? {})
  );
  // Open (null) until a program names its kinds: then only the module's and those are taken.
  let sessionKinds: Set<string> | null = null;
  const registerKinds = (kinds: readonly string[]): void => {
    if (
      !Array.isArray(kinds) ||
      !kinds.every((kind) => typeof kind === "string" && KIND.test(kind))
    )
      throw new TypeError(
        `sessions.registerKinds: expected kinds like "night_roll", received ${JSON.stringify(kinds)}`
      );
    sessionKinds ??= new Set(SESSION_KINDS);
    for (const kind of kinds) sessionKinds.add(kind);
  };
  if (options.sessionKinds !== undefined) registerKinds(options.sessionKinds);

  // Prepared once per SQL text: the service's statements are a fixed set.
  const statements = new Map<string, SqlStatement>();
  const prepare = (sql: string): SqlStatement => {
    let statement = statements.get(sql);
    if (statement === undefined) {
      statement = data.db.prepare(sql);
      statements.set(sql, statement);
    }
    return statement;
  };
  const get = <T = Row>(sql: string, ...params: SqlValue[]): T | undefined =>
    prepare(sql).get(...params) as T | undefined;
  const all = <T = Row>(sql: string, ...params: SqlValue[]): T[] =>
    prepare(sql).all(...params) as T[];
  const run = (sql: string, ...params: SqlValue[]): void => {
    prepare(sql).run(...params);
  };
  const store = (table: keyof SchedulingStores): Store =>
    createStore<Row>(data, SCHEDULING_TABLES[table]);
  const stores: SchedulingStores = {
    calendar: store("calendar"),
    calendarException: store("calendarException"),
    calendarHours: store("calendarHours"),
    resource: store("resource"),
    availability: store("availability"),
    series: store("series"),
    session: store("session"),
    appointment: store("appointment"),
    plan: store("plan"),
    attendance: store("attendance"),
    statusRule: store("statusRule"),
  };

  const fail = (
    reason: keyof SchedulingTexts["errors"],
    values: Readonly<Record<string, string | number>> = {},
    fields: FieldErrors = {},
    details: Readonly<Record<string, JsonValue>> = {}
  ): never => {
    throw schedulingError(texts, reason, values, fields, details);
  };
  const invalid = (fields: FieldErrors): void => {
    if (hasErrors(fields)) fail("invalid", {}, fields);
  };
  const found = <T>(
    row: T | undefined,
    record: keyof SchedulingTexts["records"]
  ): T => row ?? fail("notFound", { record: texts.records[record] });

  const timeZone = (): string =>
    options.timeZone ?? readCompany(data)?.time_zone ?? DEFAULT_ZONE;
  /** Now, in milliseconds, on the file's clock (never going back). */
  const nowMs = (): number => Date.parse(data.now());
  /** The day of an instant on the company's clock. */
  const dayAt = (ms: number): string =>
    wallOfInstant(ms, timeZone()).slice(0, 10);

  /**
   * Asks before a record is put on a day gone by, when the program wants it asked; one that stays
   * on its day is not asked about again.
   */
  const askPastDay = (
    moves: readonly { startsAt: string; previous: Stretch | null }[],
    options_: WriteOptions | undefined
  ): void => {
    if (
      options.ask?.pastDay !== true ||
      options_?.accept?.includes("past_day") === true
    )
      return;
    const today = dayAt(nowMs());
    const past = moves
      .filter(
        ({ startsAt, previous }) =>
          startsAt.slice(0, 10) !== previous?.startsAt.slice(0, 10)
      )
      .map(({ startsAt }) => startsAt.slice(0, 10))
      .find((day) => day < today);
    if (past !== undefined)
      fail("pastDay", { date: dayTr(past) }, {}, { accept: "past_day" });
  };

  const guard = (event: GuardEvent): void => {
    const reason = options.writeGuard?.(event);
    if (typeof reason === "string" && reason !== "")
      throw new SchedulingError(reason, "PERIOD_LOCKED", {
        details: { reason: "periodLocked" },
      });
  };
  const emit = (event: SchedulingEvent): void => {
    emitter?.(event);
  };

  /**
   * Moves a record's `version` after a write that changed only its parts (a calendar's day, a
   * resource's hours, a series' session, a session's participant): a copy of the record read
   * before is then refused as stale (`VERSION_CONFLICT`), as a change of its own fields is.
   */
  const touch = (owner: PartsOwner, id: string): void => {
    const row = stores[owner].get(id);
    // A record removed already (a resource whose hours are cleared after it) has no lock to move.
    if (row === undefined) return;
    stores[owner].update(id, row.version as number, {
      parts_changes: (row.parts_changes as number) + 1,
    });
  };

  // ── Resources ──────────────────────────────────────────────────────────────────────────────
  const resolverOf = (kind: string): ResourceResolver =>
    resolvers.get(kind) ??
    (kind === COUNTABLE
      ? fail("resolverRequired", { kind })
      : fail("unknownKind", { kind }));
  const capacityOf = (resource: Resource): number => {
    const resolver = resolverOf(resource.kind);
    if (resolver.capacity === undefined)
      return resource.kind === COUNTABLE
        ? fail("resolverRequired", { kind: COUNTABLE })
        : 1;
    return Math.max(0, Math.floor(resolver.capacity(resource)));
  };
  const resourceRow = (id: string, deleted = false): Resource | undefined => {
    const row = stores.resource.get(id, { deleted });
    return row === undefined ? undefined : toResource(row);
  };
  /** The resources of a record, read and checked: live, and one unit unless countable. */
  const holdResources = (uses: readonly ResourceUseInput[]): HeldResource[] =>
    uses.map((input) => {
      const resource = found(resourceRow(input.resourceId), "resource");
      const capacity = capacityOf(resource);
      const quantity = input.quantity ?? 1;
      if (quantity > 1 && resource.kind !== COUNTABLE && capacity <= 1)
        invalid({ resources: texts.fields.invalid });
      return {
        use: useOf(resource.id, quantity, input.prepMin),
        resource,
        capacity,
      };
    });

  // ── Working calendar ───────────────────────────────────────────────────────────────────────
  const calendarRow = (id: string): WorkingCalendar | undefined => {
    const row = stores.calendar.get(id);
    return row === undefined ? undefined : toCalendar(row);
  };
  const calendarOfBranch = (branch: string | null): WorkingCalendar | null => {
    const row =
      get(
        "SELECT * FROM scheduling_calendar WHERE branch_key = ? AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1",
        branch ?? ""
      ) ??
      get(
        "SELECT * FROM scheduling_calendar WHERE branch_key = '' AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1"
      );
    return row === undefined ? null : toCalendar(row);
  };
  /** A resource's calendar: its own, its branch's, or the company's; null when none. */
  const calendarOf = (resource: Resource): WorkingCalendar | null =>
    (resource.calendarId === null
      ? undefined
      : calendarRow(resource.calendarId)) ?? calendarOfBranch(resource.branch);
  const holidaysAt = (date: string): HolidayInfo[] => {
    if (date < holidays.coverage.from || date > holidays.coverage.to)
      fail("outsideHolidayCalendar", {
        date: dayTr(date),
        from: dayTr(holidays.coverage.from),
        to: dayTr(holidays.coverage.to),
      });
    return [...holidays.holidaysOn(date)];
  };
  /** The calendar with the hours it kept on a day: a past day's are not today's. */
  const calendarOn = (
    calendar: WorkingCalendar,
    date: string
  ): WorkingCalendar => {
    const past = get<{ hours: string }>(
      "SELECT hours FROM scheduling_calendar_hours WHERE calendar_id = ? AND valid_to >= ? AND deleted_at IS NULL ORDER BY valid_to LIMIT 1",
      calendar.id,
      date
    );
    return past === undefined
      ? calendar
      : { ...calendar, hours: JSON.parse(past.hours) as WeekHours };
  };
  /** A day of a calendar (or of none: open all day). */
  const dayOf = (
    calendar: WorkingCalendar | null,
    date: string
  ): CalendarDay => {
    const exception =
      calendar === null
        ? undefined
        : get<{
            hours: string;
            name: string | null;
            half_day: number;
            behavior: HolidayBehavior;
          }>(
            "SELECT hours, name, half_day, behavior FROM scheduling_calendar_exception WHERE calendar_id = ? AND date = ? AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1",
            calendar.id,
            date
          );
    return calendarDay({
      date,
      calendar: calendar === null ? null : calendarOn(calendar, date),
      exception:
        exception === undefined
          ? null
          : {
              hours: JSON.parse(exception.hours) as TimeRange[],
              name: exception.name,
              halfDay: exception.half_day === 1,
              behavior: exception.behavior,
            },
      holidays:
        calendar?.observeHolidays === true && exception === undefined
          ? holidaysAt(date)
          : [],
    });
  };

  /**
   * A resource's open hours by day: its calendar's, cut to its availability. A search over many
   * resources gives them one `days`, so a calendar they share is read once a day.
   */
  const hoursReader = (
    resource: Resource,
    days = new Map<string, TimeRange[]>()
  ) => {
    const calendar = calendarOf(resource);
    const rows = all(
      'SELECT weekday, date, starts_at AS start, ends_at AS "end", available, valid_from AS validFrom, valid_to AS validTo FROM scheduling_availability WHERE resource_id = ? AND deleted_at IS NULL',
      resource.id
    ).map((row) => ({
      ...row,
      available: row.available === 1,
    })) as unknown as Parameters<typeof availabilityOn>[0];
    const calendarOn = (date: string): TimeRange[] => {
      const key = `${calendar?.id ?? ""}|${date}`;
      const hours = days.get(key) ?? dayOf(calendar, date).hours;
      days.set(key, hours);
      return hours;
    };
    const availableOn = (date: string): TimeRange[] =>
      availabilityOn(rows, date);
    return {
      calendarOn,
      availableOn,
      openOn: (date: string): TimeRange[] =>
        commonHours(calendarOn(date), availableOn(date)),
    };
  };

  // ── Derived holdings ───────────────────────────────────────────────────────────────────────
  const writeHoldings = (
    ownerType: string,
    ownerId: string,
    holdings: Holdings | null
  ): void => {
    run(
      "DELETE FROM scheduling_allocation WHERE owner_type = ? AND owner_id = ?",
      ownerType,
      ownerId
    );
    if (holdings === null) return;
    for (const held of allocationsOf(ownerType, ownerId, holdings))
      run(
        "INSERT INTO scheduling_allocation (owner_type, owner_id, resource_id, units, starts_at, ends_at, branch, title, group_name, status, prep_min) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ownerType,
        ownerId,
        held.resourceId,
        held.quantity,
        held.startsAt,
        held.endsAt,
        held.branch,
        held.title,
        held.groupName,
        held.status,
        held.prepMin ?? null
      );
  };
  /** No holding that began before this is still held at `startsAt`: the longest one is not so long. */
  const heldSince = (startsAt: string): string => {
    const [longest] = all(
      `SELECT ${HOLDING_LENGTH_SQL} AS days FROM scheduling_allocation ORDER BY ${HOLDING_LENGTH_SQL} DESC LIMIT 1`
    );
    return addMinutes(
      startsAt,
      -Math.ceil(((longest?.days as number | undefined) ?? 0) * 1440) - 1
    );
  };
  const holdingsOf = (
    resourceId: string,
    stretch: Stretch,
    except: { type: string; id: string | null }
  ) =>
    all(
      "SELECT * FROM scheduling_allocation WHERE resource_id = ? AND starts_at >= ? AND starts_at < ? AND ends_at > ? AND NOT (owner_type = ? AND owner_id = ?) ORDER BY starts_at, owner_id",
      resourceId,
      heldSince(stretch.startsAt),
      stretch.endsAt,
      stretch.startsAt,
      except.type,
      except.id ?? ""
    ).map(toAllocation);

  // ── Conflicts ──────────────────────────────────────────────────────────────────────────────
  const itemOf = (allocation: Allocation): ConflictItem => {
    const branchName =
      options.scope?.branchName?.(allocation.branch) ?? allocation.branch;
    const { startsAt, endsAt, groupName } = allocation;
    return (options.scope?.visible?.(allocation.branch) ?? true)
      ? {
          visible: true,
          ownerType: allocation.ownerType,
          ownerId: allocation.ownerId,
          title: allocation.title,
          branch: allocation.branch,
          branchName,
          groupName,
          startsAt,
          endsAt,
        }
      : { visible: false, branchName, groupName, startsAt, endsAt };
  };
  /** What the sector constraints find on a record's resources, as `constraint` conflicts. */
  const constrain = (
    subject: CheckSubject,
    stretch: Stretch,
    held: readonly HeldResource[]
  ): Conflict[] => {
    const resources = held.map(({ use, resource }) => ({
      resource,
      quantity: use.quantity,
    }));
    const byId = new Map(held.map(({ resource }) => [resource.id, resource]));
    return [...constraints].flatMap(([rule, constraint]) =>
      [...(constraint({ ...subject, ...stretch, resources }) ?? [])].flatMap(
        (finding): Conflict[] => {
          const resource = byId.get(finding.resourceId as ResourceId);
          // A finding about a resource the record does not hold is not the record's problem.
          return resource === undefined
            ? []
            : [
                {
                  kind: "constraint",
                  resourceId: resource.id,
                  resourceName: resource.name,
                  ...stretch,
                  item: null,
                  capacity: null,
                  used: null,
                  rule,
                  reason: finding.reason,
                },
              ];
        }
      )
    );
  };

  /**
   * What a record would meet on each of its resources: a resource out of service; another
   * record on a unit resource; more units in use at once than a countable resource has; time
   * outside its calendar (closed, a holiday); time outside its availability. Conflict checking
   * does not depend on the user's scope; what it shows does.
   */
  const check = ({
    ownerType,
    ownerId,
    stretch,
    held,
    pending = [],
    replacing = new Set(),
    subject,
  }: CheckRequest): Conflict[] => [
    ...held.flatMap(({ use, resource, capacity }) => {
      const conflicts: Conflict[] = [];
      // Others may not take its preparation; the hours it is open need not cover it.
      const taken: Stretch = {
        startsAt: stretch.startsAt,
        endsAt: addMinutes(stretch.endsAt, use.prepMin ?? 0),
      };
      const base = {
        resourceId: resource.id as ResourceId,
        resourceName: resource.name,
        startsAt: stretch.startsAt,
        endsAt: stretch.endsAt,
        item: null,
        capacity: null,
        used: null,
      };
      if (resource.status !== "in_service")
        conflicts.push({ ...base, kind: "out_of_service" });
      const others = [
        ...holdingsOf(resource.id, taken, {
          type: ownerType,
          id: ownerId,
        }).filter((each) => !replacing.has(each.ownerId)),
        ...pending.filter(
          (each) =>
            each.resourceId === resource.id &&
            each.startsAt < taken.endsAt &&
            each.endsAt > taken.startsAt
        ),
      ];
      // A kind whose resolver counts more than one unit is counted as a countable one is.
      if (resource.kind !== COUNTABLE && capacity <= 1)
        for (const other of others)
          conflicts.push({ ...base, kind: "overlap", item: itemOf(other) });
      else {
        const used = peakUsage(
          [...others, { ...taken, quantity: use.quantity }],
          taken
        );
        if (used > capacity)
          conflicts.push({
            ...base,
            kind: "capacity",
            item: others[0] === undefined ? null : itemOf(others[0]),
            capacity,
            used,
          });
      }
      const hours = hoursReader(resource);
      const closed = uncovered(stretch, hours.calendarOn);
      if (closed !== null)
        conflicts.push({ ...base, ...closed, kind: "closed" });
      const away = uncovered(stretch, hours.availableOn);
      if (away !== null)
        conflicts.push({ ...base, ...away, kind: "unavailable" });
      return conflicts;
    }),
    ...constrain(subject, stretch, held),
  ];

  /**
   * Lets a write through its conflicts: none, or an override with a reason (kept on the record
   * and as a journal event once written). Without one the write is refused with `CONFLICT`, the
   * conflicts in its details.
   */
  const settle = (
    conflicts: readonly Conflict[],
    options_: WriteOptions | undefined
  ): string | null => {
    if (conflicts.length === 0) return null;
    if (options_?.override === undefined)
      return fail(
        "conflict",
        { message: conflictMessage(conflicts, texts.conflicts) },
        {},
        { conflicts: conflicts as unknown as JsonValue }
      );
    const reason = options_.override.reason;
    if (typeof reason !== "string" || reason.trim() === "")
      return fail("invalid", {}, { reason: texts.fields.reasonRequired });
    return reason.trim();
  };
  const journalOverride = (
    table: string,
    rowId: string,
    conflicts: readonly Conflict[],
    reason: string | null
  ): void => {
    if (reason === null) return;
    data.journal.event({
      type: OVERRIDE_EVENT,
      table,
      rowId,
      data: { conflicts: conflicts as unknown as JsonValue },
      reason,
    });
  };

  /** The version a change names: a whole number from 1, else the field to correct. */
  const versionOf = (version: unknown): number => {
    if (!Number.isSafeInteger(version) || (version as number) < 1)
      invalid({ version: texts.fields.required });
    return version as number;
  };

  /** A stretch asked for (days, both included, or wall times), checked. */
  const stretchOf = (from: unknown, to: unknown): Stretch => {
    const startsAt = startOf(from);
    const endsAt = endOf(to);
    invalid(validateRange(startsAt, endsAt, texts.fields));
    return { startsAt: startsAt as string, endsAt: endsAt as string };
  };

  return {
    data,
    texts,
    stores,
    offers,
    recurrence,
    resolvers,
    constraints,
    registerKinds,
    /** The session kinds taken: null while any kind is (no program named its own). */
    sessionKinds: (): ReadonlySet<string> | null => sessionKinds,
    options,
    get,
    all,
    run,
    tx: <T>(work: () => T): T => data.transaction(work),
    fail,
    invalid,
    found,
    newId: () => newId(),
    timeZone,
    nowMs,
    dayAt,
    nowWall: (): string => wallOfInstant(nowMs(), timeZone()),
    instantOf: (wall: string): number => instantOfWall(wall, timeZone()),
    guard,
    emit,
    touch,
    dayTr,
    resolverOf,
    capacityOf,
    resourceRow,
    holdResources,
    calendarRow,
    calendarOfBranch,
    calendarOf,
    holidaysAt,
    dayOf,
    hoursReader,
    writeHoldings,
    holdingsOf,
    constrain,
    check,
    settle,
    journalOverride,
    stretchOf,
    askPastDay,
    heldSince,
    versionOf,
  };
};

export { allocationsOf, BUILT_IN_KINDS, COUNTABLE, createContext, KIND, useOf };
export type {
  CheckRequest,
  CheckSubject,
  Context,
  PartsOwner,
  GuardEvent,
  HeldResource,
  HolidayPort,
  Holdings,
  RecurrencePort,
  SchedulingEvent,
  SchedulingHost,
  SchedulingServiceOptions,
  SchedulingStores,
  ScopePort,
  WriteGuard,
};
