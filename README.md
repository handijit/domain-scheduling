# @handijitcom/domain-scheduling

> Formerly `@handijit/domain-scheduling` 0.1.1 (unpublished); see [Migrating](#migrating-from-handijitdomain-scheduling).

[![npm version](https://img.shields.io/npm/v/@handijitcom/domain-scheduling.svg)](https://www.npmjs.com/package/@handijitcom/domain-scheduling)
[![npm downloads](https://img.shields.io/npm/dm/@handijitcom/domain-scheduling.svg)](https://www.npmjs.com/package/@handijitcom/domain-scheduling)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-scheduling.svg)](./LICENSE)

Resource planning for Han Dijit's desktop programs (the service engine's `planning` module, and
the membership engine's lessons), in plain TypeScript on `@handijitcom/data`'s contract layer:
**resources** an engine plans (a mechanic, a lift, a classroom, eight machines) with skills and a
status, **working calendars** with `@handijitcom/tr-codes`' public holidays, eves and days of
their own, each resource's **availability** and leaves, and the records that hold resources:
**appointments**, **sessions** and **plan entries** in local wall-clock time, each **checked on
every resource it takes** (another record, more units than a countable resource has, closed hours
or a holiday, time away, a broken resource, a sector constraint). A refusal names what it meets;
an override needs a reason the record and the journal keep. On top: **recurring series** on
`@handijitcom/recurrence` rules, the **first resource to come free**, the **candidates** for a
stretch (re-staffing), free times, occupancy, the calendar board, and the membership engine's
**roll call**, status rules, cancellation window and **waiting list** with offers that run out.

- **On the data contract.** Every table is declared with its class (`defineTable`), keyed by
  UUIDv7, with `version` (the optimistic lock only), ISO 8601 times and soft deletes, written
  through data's record store and journal. Wall-clock times stay on the company's clock, never
  UTC; the company's time zone (`data_company.time_zone`) enters only where an instant meets a wall
  time. Resources sort by `name_sort` (`@handijitcom/tr`'s `sortKeyTr`) and are searched on data's
  folded `search` column. A change of a record's parts (a calendar's days, a resource's hours, a
  series' sessions, a session's participants) moves the record's `version`.
- **No dependencies.** Peers: `@handijitcom/data`, `@handijitcom/date`,
  `@handijitcom/recurrence`, `@handijitcom/tr`, `@handijitcom/tr-codes`.
- **Three entries by environment**: `@handijitcom/domain-scheduling` (pure: the rules, wall-clock
  time, conflict sentences, validation, `SchedulingError`, the texts, the bridge),
  `@handijitcom/domain-scheduling/sqlite` (tables, migration, the service; no Node import of its
  own) and `@handijitcom/domain-scheduling/testing` (the service through data's local bridge).
- **Tested**: 103 tests, 100 % statements, branches, functions and lines, on real SQLite; the
  packed tarball installed and run in a clean project as ES module and CommonJS.

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [When to use it](#when-to-use-it)
- [Concepts](#concepts)
- [API reference](#api-reference)
- [Events and hooks](#events-and-hooks)
- [Tables](#tables)
- [Errors](#errors)
- [Migrating from @handijit/domain-scheduling](#migrating-from-handijitdomain-scheduling)
- [Bundle size](#bundle-size)
- [TypeScript](#typescript)
- [FAQ and troubleshooting](#faq-and-troubleshooting)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [License](#license)

## Requirements

| Entry                                    | Runs in                                 | Needs                                                                                                                       |
| ---------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `@handijitcom/domain-scheduling`         | anywhere (main, data process, renderer) | `@handijitcom/data` ^2.0.0, `@handijitcom/date` ^1.0.0, `@handijitcom/recurrence` ^1.0.0, `@handijitcom/tr` ^1.1.0          |
| `@handijitcom/domain-scheduling/sqlite`  | the process that owns the database      | the above, `@handijitcom/tr-codes` ^1.0.0; a data context (`createDataContext`) over the program's `node:sqlite` connection |
| `@handijitcom/domain-scheduling/testing` | a test runner                           | the above                                                                                                                   |

Node.js 24 or later (or Electron's utility process).

## Installation

```sh
npm install @handijitcom/domain-scheduling @handijitcom/data @handijitcom/date @handijitcom/recurrence @handijitcom/tr @handijitcom/tr-codes
```

## Quick start

```ts
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createSchedulingService,
  migrateSchedulingSchema,
} from "@handijitcom/domain-scheduling/sqlite";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateSchedulingSchema(db);
const scheduling = createSchedulingService(createDataContext(db), {
  // The service engine's own kind: a lift holds one record at a time.
  resources: { lift: {} },
});

scheduling.calendar.save({
  name: "Atölye",
  hours: { "1": [{ start: "09:00", end: "18:00" }] },
});
const lift = scheduling.resources.save({ kind: "lift", name: "Lift 1" });
const mechanic = scheduling.resources.save({
  kind: "person",
  name: "Usta Hasan",
  subjectType: "employee.staff",
  subjectId: "0193a3c4-7e21-7a3b-9c4d-000000000001",
});

scheduling.appointments.save({
  startsAt: "2026-11-16T10:00",
  endsAt: "2026-11-16T11:30",
  resources: [{ resourceId: lift.id }, { resourceId: mechanic.id }],
  title: "34 ABC 123",
});
scheduling.appointments.save({
  startsAt: "2026-11-16T11:00",
  endsAt: "2026-11-16T12:00",
  resources: [{ resourceId: lift.id }],
});
// SchedulingError CONFLICT:
// "Lift 1 bu saatte dolu: Pazartesi 10:00–11:30 (16.11.2026), 34 ABC 123."

scheduling.resources.firstFree({ at: "2026-11-16T10:30", kind: "lift" });
// [{ resource: Lift 1, freeAt: "2026-11-16T11:30", busyUntil: "2026-11-16T11:30" }]
```

For an engine's migration chain, `SCHEDULING_MODULE` (same entry) declares the module as
`@handijitcom/engine-kit`'s `defineEngineModule` takes it: `scheduling`, layer `domain`, its tables
and steps, nothing before it but `data` and `enginekit`.

`__tests__/readme.test.ts` runs this example.

## When to use it

Use it in a desktop program's data process to keep who and what is busy when: a workshop's lifts
and mechanics, a field team's technicians, a school's teachers and rooms. It keeps no person and
no object of its own (a resource points at `employee.staff`, `asset.object` …) and draws nothing
(`@handijitcom/app-kit`'s calendar pattern does). Not for online booking, ICS or Google Calendar
(an add-on), the workshop board's TV mode or the regional term distribution (engine servis Ek A).

## Concepts

- **Wall-clock time.** Appointments, sessions and plan entries start and end at
  `YYYY-MM-DDTHH:MM` on the company's clock and are never turned into UTC: an appointment at
  14:30 stays at 14:30 whatever happens to the time zone's rules. Hours of a day are `HH:MM`; an
  end of `00:00` after a start is midnight. The company's time zone (`data_company`, or the
  `timeZone` option) enters only where an instant meets a wall time: the cancellation window and
  an offer's timeout.
- **Resource kinds.** The module knows `person`, `object` and `countable` (its count is
  `@handijitcom/domain-asset`'s, read by the kind's resolver). An engine registers its own
  (`resources.register("lift", {})` or the `resources` option): the service engine's `lift` and
  `team`. A kind nobody registered is refused.
- **Holdings.** Every record keeps the resources it holds as JSON on its row; the derived table
  `scheduling_allocation` indexes them by resource and time (never synced). It is rewritten in the
  record's transaction; **after applying a sync package, call `rebuild()`**.
- **Conflict.** A unit resource holds one record at a time (back to back is fine); a countable
  resource holds as many units at once as its resolver's `capacity` says; a resource is open where
  its calendar (its own, its branch's, or the company's; none: always) and its availability (none:
  always) meet. Cancelled appointments and sessions and no-shows hold nothing. The check ignores
  the user's scope; what a refusal shows does not (a record out of scope shows its branch, day,
  hours and group only).
- **Override.** `{ override: { reason } }` lets a write through its conflicts; the reason is kept
  on the record (`overrideReason`) and as a journal event `scheduling.conflict.overridden` with
  the conflicts. Who may override is the engine's (`access`).
- **Planning constraints.** A sector package registers a pure function
  (`resources.registerConstraint(name, fn)` or the `constraints` option) that names the unsuitable
  resources of a record with a reason. A write meets them as `constraint` conflicts;
  `resources.candidates` leaves them out.
- **A calendar's day.** An exception's hours set the day; without hours the day is worked as usual
  (`behavior: "work"`), open until 13:00 (`halfDay`), or closed. `calendar.place(date)` says where
  work that falls on a day goes: the day, the next open day (`shift`), or nowhere (`skip`).
- **Series.** A series is a `@handijitcom/recurrence` calendar rule with a `time`, written up to its
  `until` (or the rule's end). Each occurrence's session carries `<series id>:<occurrence key>`,
  unique among live sessions, so saving the series again updates or removes only sessions that
  nothing stands on; a session changed by hand, held, cancelled or with participants is kept.
- **Seats and the waiting list.** A session with a `capacity` takes participants while seats last,
  then puts them on the waiting list. A seat freed goes to the first one waiting as an offer that
  runs out (60 minutes, 15 within three hours of the start); `expireOffers()` (the engine's
  scheduler) passes offers that ran out to the next.
- **Parts and the lock.** A calendar's days, a resource's hours, a series' sessions and a
  session's participants are parts of their record: a write of a part moves the record's `version`
  (`parts_changes` counts them), so a screen that read the record before saves a stale copy and
  gets `VERSION_CONFLICT`. A write that changes nothing moves nothing.

## API reference

### Pure entry (`@handijitcom/domain-scheduling`)

| Group      | Exports                                                                                                                                                                                                                                                                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rules      | `calendarDay`, `availabilityOn`, `commonHours`, `uncovered`, `freeOn`, `minutesIn`, `peakUsage`, `saturated`, `earliestFit`, `cancelledOnTime`, `offerExpiry`                                                                                                                                                                                                              |
| Wall-clock | `isWallTime`, `addMinutes`, `minutesBetween`, `overlaps`, `daysOf`, `startOf`, `endOf`, `instantOfWall`, `wallOfInstant`                                                                                                                                                                                                                                                   |
| Sentences  | `conflictMessage`, `describeConflict`, `describeItem`, `describeStretch`, `SCHEDULING_TEXTS`, `mergeSchedulingTexts`, `fillText`                                                                                                                                                                                                                                           |
| Validation | `validateResourceInput`, `validateAvailabilityInput`, `validateCalendarInput`, `validateCalendarExceptionInput`, `validateAppointmentInput`, `validateSessionInput`, `validateSeriesInput`, `validatePlanInput`, `validateStatusRuleInput`, `validateAwayInput`, `validateCandidateQuery`, `validateRange`                                                                 |
| Errors     | `SchedulingError`, `isSchedulingError`, `schedulingError(texts, reason, values, fields, details)`, `fieldErrorsOf`, `hasErrors`                                                                                                                                                                                                                                            |
| Constants  | `RESOURCE_KINDS`, `RESOURCE_STATUSES`, `APPOINTMENT_STATUSES`, `SESSION_STATUSES`, `SESSION_KINDS`, `ATTENDANCE_STATUSES`, `MARK_STATUSES`, `SEAT_STATUSES`, `ATTENDANCE_SOURCES`, `CONFLICT_KINDS`, `HALF_DAY_RULES`, `HOLIDAY_BEHAVIORS`, `DEFAULT_OFFERS`, `DEFAULT_STATUS_RULES`, the `MAX_*` limits, `SCHEDULING_EVENTS`, `SCHEDULING_RECORD_TYPES`, `OVERRIDE_EVENT` |
| Bridge     | `createSchedulingClient`, `createSchedulingDispatcher`, `flattenSchedulingApi`, `nestSchedulingClient`, `SCHEDULING_API_METHODS`, `SCHEDULING_WRITE_METHODS`, `SCHEDULING_ERROR_REVIVERS`: the methods cross by their dotted names (`"sessions.save"`), the client is grouped like the service                                                                             |

### Service (`@handijitcom/domain-scheduling/sqlite`)

`createSchedulingService(ctx, { recurrence, holidays, resources, constraints, sessionKinds,
writeGuard, onEvent, scope, statusFilter, seats, cancelWindowMin, offers, timeZone, texts })`,
where `ctx` is `@handijitcom/data`'s context or an engine context `{ data, events }`
(`@handijitcom/engine-kit`). `migrateSchedulingSchema(db)` (one step, version 1),
`schedulingSchemaVersion(db)`, `SCHEDULING_TABLES`, `SCHEDULING_SCHEMA_SQL`,
`SCHEDULING_SCHEMA_VERSION`.

| Group          | Methods                                                                                                                                                                                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resources`    | `register(kind, resolver)`, `registerConstraint(name, fn)`, `save`, `get`, `list({ kind, status, branch, skills, search })`, `remove`, `firstFree({ at, kind, skills, branch, durationMin, quantity, filter })`, `candidates({ startsAt, endsAt, kind, skills, branch, region, resourceIds, quantity, owner, record, all })` |
| `availability` | `save`, `list({ resourceId, from, to })`, `remove`, `openHours({ resourceId, from, to })`, `freeTimes({ resourceIds, from, to, minMinutes })`, `markAway({ resourceId, from, to, start, end, note })`                                                                                                                        |
| `calendar`     | `save`, `get`, `list`, `remove`, `saveException({ …, halfDay, behavior })`, `removeException`, `exceptions(calendarId)`, `days({ from, to, calendarId, branch })`, `loadHolidays({ calendarId, year, behavior })`, `place({ date, calendarId, branch, fallback })`                                                           |
| `appointments` | `save(input, { override })`, `get`, `list`, `setStatus`, `link(id, version, { type, id }, { arrive })`, `cancel(id, reason)`, `check`                                                                                                                                                                                        |
| `sessions`     | `save(input, { override })`, `get`, `list`, `cancel(id, reason)`, `remove`, `check`, `previewSeries(series, range)`, `saveSeries(series, { override })`, `getSeries`, `listSeries`, `registerKinds(kinds)`, `kinds()`                                                                                                        |
| `plan`         | `save(input, { override })`, `get`, `list`, `remove`, `check`, `board({ from, to, resourceIds, branch, kind })`                                                                                                                                                                                                              |
| `attendance`   | `mark(sessionId, contactId, status, source, { note, makeup })`, `close(sessionId)`, `list`, `history({ contactId, from, to })`, `enroll`, `cancel`, `acceptOffer`, `expireOffers()`                                                                                                                                          |
| `statusRules`  | `save({ status, …flags, version })`, `list()`                                                                                                                                                                                                                                                                                |
| —              | `freeSlots({ filter, from, to })`, `occupancy({ resource, from, to })`, `rebuild()`                                                                                                                                                                                                                                          |

How the service engine's operations meet it: `planning.board` → `plan.board`;
`planning.appointment.save` and `.cancel` → `appointments.save` and `.cancel`; `planning.assign`
and `planning.moveCard` → `plan.save`; `planning.suggestResource` → `resources.firstFree` (a
broken lift is left out); `planning.reschedule.suggest` → `resources.candidates`;
`staff.availability.markAbsent` → `availability.markAway` (with the records it meets).

### Testing (`@handijitcom/domain-scheduling/testing`)

`asSchedulingClient(service, { readOnly })`: the service through `@handijitcom/data`'s local
bridge, as a screen calls it.

## Events and hooks

| Event                              | When                                                    | Carries                                                                |
| ---------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------- |
| `scheduling.attendance.marked`     | A participant's status changed (a mark, a cancellation) | session, contact, status and the one before, source, both status rules |
| `scheduling.attendance.closed`     | A roll call was closed                                  | every participant with its status rule                                 |
| `scheduling.attendance.offered`    | A freed seat was offered to the first one waiting       | session, contact, when the offer runs out                              |
| `scheduling.session.cancelled`     | A session was cancelled                                 | the reason and its participants                                        |
| `scheduling.appointment.saved`     | An appointment was written                              | its id                                                                 |
| `scheduling.appointment.cancelled` | An appointment was cancelled                            | its id and the reason                                                  |

Events are raised inside the write's transaction (`onEvent`, or the engine context's bus).
`writeGuard(event)` is asked before each write of an appointment, a session, a series, a plan
entry or a participant (`{ record, op, value, previous, session }`) and refuses it by returning
the sentence to show (`PERIOD_LOCKED`). `scope.visible(branch)` and `scope.branchName(branch)`
shape a refusal's view of records outside the user's scope.

## Tables

Prefix `scheduling_` (data contract §2).

| Table                           | Class     | What                                                                                                                                                   |
| ------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scheduling_resource`           | main      | A resource: kind, name, `name_sort`, code, subject (`subject_type`, `subject_id`), skills, status, branch, region, calendar, daily minutes, attributes |
| `scheduling_availability`       | main      | A resource's weekly hours (`weekday`) or a dated row (`date`, `available`)                                                                             |
| `scheduling_calendar`           | main      | A working calendar: weekly hours (JSON), holidays observed, eves; unique per branch (`branch_key`)                                                     |
| `scheduling_calendar_exception` | main      | A calendar's day with other hours, a half day and a behavior (unique `exception_key`)                                                                  |
| `scheduling_appointment`        | main      | An appointment: wall-clock start and end, status, the customer's account (`account_id`), subject, link, resources (JSON)                               |
| `scheduling_series`             | main      | A recurring series: rule (JSON), last day, the session fields                                                                                          |
| `scheduling_session`            | main      | A session: wall-clock start and duration, seats, window, status, roll call closed; unique `occurrence_key`                                             |
| `scheduling_plan`               | main      | A resource plan entry for an engine's record (`owner_type`, `owner_id`, e.g. `workorder.work_order`)                                                   |
| `scheduling_attendance`         | main      | A participant: status, waiting place, offer, mark, source, make-up; unique `attendance_key`                                                            |
| `scheduling_status_rule`        | main      | An attendance status's rule; unique `status`                                                                                                           |
| `scheduling_allocation`         | derived   | The holdings by resource and time, rebuilt from the records (never synced)                                                                             |
| `scheduling_schema`             | auxiliary | The version of the module's tables                                                                                                                     |

## Errors

`SchedulingError` (`@handijitcom/data`'s `ServiceError`), its `message` a Turkish sentence, its
`code` one of the data contract's (§10), its `details.reason` the refusal:

| Code            | Reasons (`details.reason`)                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `INVALID`       | `invalid` (with `fields`), `unknownKind`, `resolverRequired`, `outsideHolidayCalendar`, `calendarExists`                  |
| `NOT_FOUND`     | `notFound`, `subjectNotFound`                                                                                             |
| `CONFLICT`      | `conflict` (with `details.conflicts`)                                                                                     |
| `WRONG_STATUS`  | `notCancellable`, `sessionCancelled`, `attendanceClosed`, `alreadyEnrolled`, `noOffer`, `offerExpired` (`details.status`) |
| `BLOCKED`       | `hasAttendance`                                                                                                           |
| `LIMIT_REACHED` | `tooManyOccurrences`                                                                                                      |
| `PERIOD_LOCKED` | `periodLocked` (the write guard's sentence)                                                                               |

A stale or removed record is data's `DataError` (`VERSION_CONFLICT`, `DELETED`, `NOT_FOUND`).

## Migrating from @handijit/domain-scheduling

1.0.0 is 0.1.1 under the `@handijitcom` scope with the owner's decisions taken before the first
release. An archive build (with its archive peers) and this one were run side by side on 155,990
random calls of the pure functions and 600 random scenarios of 300 service steps on SQLite
(180,000 steps, ids and instants named by their order); every difference is one of these:

| Before (0.1.1)                                                                                               | Now (1.0.0)                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@handijit/data` ^0.9, `@handijit/recurrence` ^0.1.2, `@handijit/tr` ^1.3, `@handijit/tr-codes` ^0.4.1       | `@handijitcom/data` ^2.0.0, `@handijitcom/date` ^1.0.0, `@handijitcom/recurrence` ^1.0.0, `@handijitcom/tr` ^1.1.0, `@handijitcom/tr-codes` ^1.0.0 |
| Kinds `bay`, `cabin`, `station`, `equipment` built in                                                        | Removed (engine servis Ek A, E6); `RESOURCE_KINDS` is `person`, `object`, `countable`; an engine registers `lift`                                  |
| `appointments.checkCapacity`, `validateExtraNeeds`, `ExtraNeed`, `CapacityCheck`                             | Removed (engine servis Ek A: "ek kaynak denetimi", E6)                                                                                             |
| `availability.slots`, `validateSlotQuery`, `SlotQuery`, `TimeSlot`, `DEFAULT_SLOT_MIN`, `fields.slotStep`    | Removed (engine servis Ek A, E6: the half-hour grid); `availability.freeTimes` stays                                                               |
| `plan.distribute`, `distributeJobs`, `validateDistributionInput`, `MAX_DISTRIBUTION_DAYS` and their types    | Removed (engine servis Ek A: "Dönem dağıtımı")                                                                                                     |
| Codes `INVALID_INPUT`, `UNKNOWN_KIND`, `RESOLVER_REQUIRED`, `OUTSIDE_HOLIDAY_CALENDAR`, `CALENDAR_EXISTS`    | `INVALID` with `details.reason`                                                                                                                    |
| `SUBJECT_NOT_FOUND`                                                                                          | `NOT_FOUND`, `details.reason: "subjectNotFound"`                                                                                                   |
| `NOT_CANCELLABLE`, `SESSION_CANCELLED`, `ATTENDANCE_CLOSED`, `ALREADY_ENROLLED`, `NO_OFFER`, `OFFER_EXPIRED` | `WRONG_STATUS` with `details.reason` and `details.status`                                                                                          |
| `HAS_ATTENDANCE`, `TOO_MANY_OCCURRENCES`, `PERIOD_CLOSED`                                                    | `BLOCKED`, `LIMIT_REACHED`, `PERIOD_LOCKED`                                                                                                        |
| `SCHEDULING_TEXTS.errors` keyed by code (`NOT_FOUND`, …); `schedulingError(texts, code, …)`                  | Keyed by reason (`notFound`, …); `schedulingError(texts, reason, …)`; the unused `PERIOD_CLOSED` and `fields.hoursRequired` sentences are gone     |
| A day's, an hour's, a session's or a participant's write keeps its record's `version`                        | It moves the record's `version` (`parts_changes`); a stale copy is refused                                                                         |
| The same mark again re-stamps `markedAt` and moves the participant's `version`                               | It changes nothing                                                                                                                                 |
| Resources listed by the bytes of their names; first-free and candidate ties by `localeCompare`               | `name_sort` (`sortKeyTr`) everywhere: `(sort_order, name_sort, id)`                                                                                |
| The holiday sentence names 19.03.1981–31.12.2035 whatever the holiday port covers                            | It names the port's days                                                                                                                           |
| `fillText("{constructor}")` writes `Object`'s source                                                         | Only the values' own fields fill a mark                                                                                                            |
| Appointment `contactId` (column `contact_id`, query `contactId`)                                             | `accountId` (`account_id`, `party.account`: the customer, data contract §2)                                                                        |
| Attendance source `lan` (a phone on the local network)                                                       | Removed (no local-network screens or devices in this version: D18, engine servis Ek A)                                                             |
| `SCHEDULING_SCHEMA_V1_SQL` and a second step                                                                 | `SCHEDULING_SCHEMA_SQL`, one step                                                                                                                  |
| Example types `party.contact`, `uye.group`; Turkish `specName`s                                              | `employee.staff`, `membership.group`, `workorder.work_order`; no `specName`                                                                        |
| `program-tools verify contract`                                                                              | The package's own tests                                                                                                                            |

## Bundle size

| File                | Raw       | Gzip     | Brotli   | Gzip budget |
| ------------------- | --------- | -------- | -------- | ----------- |
| `build/index.mjs`   | 48.49 kB  | 14.24 kB | 12.38 kB | 15.50 kB    |
| `build/sqlite.mjs`  | 122.57 kB | 25.75 kB | 21.50 kB | 28.00 kB    |
| `build/testing.mjs` | 0.98 kB   | 0.52 kB  | 0.44 kB  | 0.80 kB     |

| Entry       | ESM                 | CommonJS            | Types                                       |
| ----------- | ------------------- | ------------------- | ------------------------------------------- |
| `.`         | `build/index.mjs`   | `build/index.cjs`   | `build/index.d.mts`, `build/index.d.ts`     |
| `./sqlite`  | `build/sqlite.mjs`  | `build/sqlite.cjs`  | `build/sqlite.d.mts`, `build/sqlite.d.ts`   |
| `./testing` | `build/testing.mjs` | `build/testing.cjs` | `build/testing.d.mts`, `build/testing.d.ts` |

## TypeScript

Every model, input, query and result type is exported from the pure entry; ids are
`@handijitcom/data`'s branded `Id<"scheduling.resource">` and kin (`ResourceId`, `AppointmentId`,
`SessionId` …). `SchedulingClient` is `SchedulingApi` with every method a promise and the
in-process registrations left out. The other entries import the pure one by its published name, so
a program holds one `SchedulingError` class whichever entry threw.

## FAQ and troubleshooting

- **`VERSION_CONFLICT` on a calendar, a resource, a series or a session nobody edited**: one of its
  parts changed (a day, hours, a session, a participant); read it again and repeat.
- **"“lift” kaynak türü tanımlı değil."**: the engine has not registered the kind; pass
  `resources: { lift: {} }` or call `resources.register`.
- **The board is empty after a sync**: call `rebuild()` after applying a sync package.

## Contributing

```sh
npm install
npm run verify
```

`verify` runs lint (with Prettier), the architecture rules, type checks, the tests with 100 %
coverage, the build, the build checks (each entry imports only what its process can load, ES
modules and CommonJS export the same names), the size budget, publint, attw and the tarball smoke
test.

## Releasing

Add the version's section to `CHANGELOG.md`, raise the version in `package.json`, push to
`master`: the publish workflow verifies, publishes with provenance, tags `v<version>` and creates
the GitHub Release. A version already on npm is skipped.

## License

MIT
