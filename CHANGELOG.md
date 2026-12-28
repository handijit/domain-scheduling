# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.9.0] - 2026-12-28

### Added

- `appointments.reopen(id, version, options?)` and `sessions.reopen(id, version, options?)` take a cancellation back, on
  a past day too: the record holds its hours and resources again and the cancellation's reason is cleared. Hours given
  away meanwhile are refused as `save` refuses them (`CONFLICT`, let through with `override`); a record not cancelled is
  refused (`notCancelled`). Events `scheduling.appointment.reopened` and `scheduling.session.reopened`.

## [1.8.0] - 2026-12-28

### Added

- `appointments.remove(id, version)` deletes an appointment entered by mistake, whatever its status, and frees its hours
  (`scheduling.appointment.removed`).
- An appointment without a resource, `unassigned: true`: who does it is chosen later.
- The option `ask: { pastDay: true }`: an appointment or a plan entry put on a day before today is asked about
  (`pastDay`, answered with `accept: ["past_day"]`). Off by default.

- `attendance.reopen(sessionId)` opens a closed roll call again: the session is planned and its marks stay
  (`scheduling.attendance.reopened`). One not closed is refused (`attendanceNotClosed`).
- `attendance.enroll(…, { overCapacity: true })` gives a seat in a full session, also to one on its waiting list.

### Changed

- `appointments.cancel` needs no reason; the event then carries an empty one.

## [1.7.0] - 2026-12-26

### Added

- `attendance.unmark(sessionId, contactId, { version, previous })`: takes one mark back. The participant is
  as before it (a seat, another mark), or their row goes when the mark added it
  (`scheduling.attendance.unmarked`). A row changed since the mark is refused (`VERSION_CONFLICT`), and a
  closed roll call keeps a mark for everyone.

## [1.6.0] - 2026-12-26

### Added

- `calendarHoursOnSql(calendar, day)`: the hours a calendar's week gave a day, for a report's source or
  a host's query.
- `scheduling_calendar_hours`, the schema's fourth step: the weekly hours a calendar kept until a
  change, to their last day. It starts empty, so the days before the first change read the hours at hand.

### Fixed

- A change of a calendar's weekly hours no longer changes the days gone by: the calendar's days, the open
  hours and the occupancy of a past day read the hours of that day. Changes on one day count as one.
- Saving a calendar that does not exist is refused with the module's own sentence.

## [1.5.0] - 2026-12-23

### Changed

- The board, the conflict check, the free and suggested times and the occupancy read the days asked, not
  every holding since the first year: they start as far back as the longest holding lasts, which the
  schema's third step indexes (`scheduling_allocation_length_idx`).

### Fixed

- An appointment and a plan entry last up to 366 days (`MAX_STRETCH_DAYS`): a stay of more than seven was
  refused. Sessions and a slot search's steps keep seven (`MAX_DURATION_MIN`).

## [1.4.0] - 2026-12-22

### Added

- A kind the engine registers may count units too: a resource whose resolver's `capacity` is above
  1 (a wet area for three) takes that many records at once, as a `countable` one does, in the
  conflict check, the suggested times and the candidates.

## [1.3.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves appointments, plan
  entries, resources and attendances, and the attendances' keys inside the merge's transaction
  (`SubjectMover`, `SubjectMove`). One session's two attendances become one: a roll-call mark
  before a seat, a seat before the queue, the queue before a cancellation (`merged` counts them).

## [1.2.0] - 2026-12-22

### Added

- `plan.saveGroup({ group, entries }, { override })`: the entries of a group (an appointment's
  steps) written together, all or none, checked beside one another and never against the entries
  they replace. `PlanEntry` carries `groupType` and `groupId`; `plan.list` filters by them.
  `validatePlanGroupInput`.
- `slots.suggest(query)`: the starting times at which steps that follow one another find every
  resource they need free, open and suitable together, on a five-minute grid (`gridMin`, `limit`),
  with preparation, waiting steps, one chair through several steps (`as`), preferred resources and
  the customer's own times. The search itself is pure: `suggestSlots`. `validateSlotQuery`.
- Preparation (hazırlık payı): `prepMin` on a resource a record holds (appointments, sessions,
  plan entries) and on a candidate query keeps the resource from others after the record ends.
  Holdings on the board end with it and say how much of them it is. `prepWithinGroup`.
- `heldByPlan` on an appointment's input: it may name no resource (`resources: []`) when the plan of
  its steps holds them. Without it an appointment still needs one.
- `staffResources(ctx, service, { subjectType })` from `/sqlite`: an engine's people as resources
  of the plan, with their weekly hours and the work an absence meets. The refusal `noResource`.
- A calendar only its resources keep (`forResources: true`), beside the branches' and the
  company's: a cage open day and night.
- `resources.list` filters by `subjectType` and `subjectId`.
- `DEFAULT_SLOTS`, `MAX_SLOTS`, `MAX_SLOT_DAYS`, `MAX_PREP_MIN`, `MAX_GROUP_ENTRIES`.

### Changed

- The module's schema is version 2: `scheduling_plan` gains `group_type` and `group_id`,
  `scheduling_allocation` gains `prep_min`, all empty on the rows there are. The first step is
  unchanged.
- A sector constraint asked about a plan entry is told its group (`groupType`, `groupId`).

## [1.1.1] - 2026-12-19

### Changed

- `createSchedulingDispatcher`'s `readOnly` doc names the license (revoked, expired or released),
  not a trial or a subscription (D43); the README no longer calls ICS or Google Calendar an add-on.

## [1.1.0] - 2026-12-13

### Added

- `SCHEDULING_MODULE` from `/sqlite`: the module (`scheduling`) for `@handijitcom/engine-kit`'s migration
  chain, so an engine declares it without an adapter.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/domain-scheduling` 0.1.1,
unpublished and used by no program, so the owner's decisions of 12 December 2026 are taken here
instead of in a later major: the service engine's revised `planning` module (its Ek A leaves the
1.0 resource kinds, the extra-resource check, the half-hour grid and the term distribution for a
later version), the data contract's refusal codes, English names and polymorphic types, the sort
column, the lock over a record's parts and one schema step. The three entries are the same
(`@handijitcom/domain-scheduling`, `/sqlite`, `/testing`). An archive build (with its archive
peers) and this one were run side by side on 155,990 random calls of the pure functions and 600
random scenarios of 300 service steps on SQLite (180,000 steps, ids and instants named by their
order, Berlin's daylight saving changes among the days); they differ only where listed below.
[The README's migration table](./README.md#migrating-from-handijitdomain-scheduling) lists each
change.

### Changed

- **Renamed** to `@handijitcom/domain-scheduling`; the entries import each other by the new name.
- **Refusals carry the data contract's codes** (§10): `INVALID` (was `INVALID_INPUT`,
  `UNKNOWN_KIND`, `RESOLVER_REQUIRED`, `OUTSIDE_HOLIDAY_CALENDAR`, `CALENDAR_EXISTS`), `NOT_FOUND`
  (and `SUBJECT_NOT_FOUND`), `CONFLICT`, `WRONG_STATUS` (was `NOT_CANCELLABLE`,
  `SESSION_CANCELLED`, `ATTENDANCE_CLOSED`, `ALREADY_ENROLLED`, `NO_OFFER`, `OFFER_EXPIRED`;
  `details.status` names the state), `BLOCKED` (was `HAS_ATTENDANCE`), `LIMIT_REACHED` (was
  `TOO_MANY_OCCURRENCES`) and `PERIOD_LOCKED` (was `PERIOD_CLOSED`). Every refusal names itself in
  `details.reason`; `SchedulingRefusal` types them. `SCHEDULING_TEXTS.errors` is keyed by reason
  (`notFound`, `unknownKind`, …) and `schedulingError(texts, reason, …)` takes one. The sentences
  are the same.
- **Resources sort by `name_sort`** (data contract §6), filled with `@handijitcom/tr`'s
  `sortKeyTr`: `resources.list`, the board, `firstFree` and `candidates` walk
  `(sort_order, name_sort, id)`.
- **One schema step** (`SCHEDULING_SCHEMA_VERSION` 1, was 2): `SCHEDULING_SCHEMA_SQL` replaces
  `SCHEDULING_SCHEMA_V1_SQL`; the calendar day's `half_day` and `behavior` are in it; no file was
  made before.
- **An appointment's customer is its account** (data contract §2): `accountId` (column
  `account_id`, a `party.account` id; the appointment list filters by it) replaces `contactId`
  (`contact_id`). It only ever named the customer, so it is a plain account reference, not a
  polymorphic pair. A participant's `contactId` stays.
- **English names and the data contract's types** (data contract §2): the examples and sentences
  name `employee.staff`, `asset.object`, `membership.group` and `workorder.work_order` (were
  `party.contact`, `uye.group`); the table declarations carry no Turkish `specName`.
- **Dates and time zones** come from `@handijitcom/date` (were `@handijit/tr`'s); a day in a
  sentence is written by `@handijitcom/tr`'s `formatDateTr`, with the same text.
- **Peers**: `@handijitcom/data` ^2.0.0 (was `@handijit/data` ^0.9.0), `@handijitcom/date` ^1.0.0
  (new), `@handijitcom/recurrence` ^1.0.0 (was ^0.1.2; its changed `nextAfterCompletion` is not used
  here), `@handijitcom/tr` ^1.1.0 (was ^1.3.0) and `@handijitcom/tr-codes` ^1.0.0 (was ^0.4.1).
- The tooling comes from `@handijitcom/config`; `verify` adds a build check and the tarball smoke
  test installs the peers from npm. The archive's tests, out of step with its source in places
  (a missing `version` expected as a stale write, a group type without its id, an order of
  candidates the code never gave, a journal column the file never had), are brought to the code's
  behaviour.

### Added

- `SchedulingRefusal` and `SchedulingDispatcherOptions` types.

### Fixed

- A write of a record's parts left the record's `version` as it was, so a copy read before went
  through: a calendar saved from a screen opened before a day was added, a resource before its
  hours changed, a series before one of its sessions was moved, cancelled, held or removed, a
  session before a participant enrolled, was marked or cancelled, or an offer ran out. Such a
  write now moves the record's version (a new `parts_changes` column counts them) and the stale
  save is refused with `VERSION_CONFLICT`. A write that changes nothing moves nothing.
- The same mark again (a card read twice) re-stamped the participant's `markedAt` and moved its
  `version`; it now keeps the first mark.
- The sentence for a day outside the holiday calendar named 19.03.1981–31.12.2035 even when the
  service's holiday port covers other days; it names the port's days.
- Resources were listed by the bytes of their names (Çınar after Zeki) while first-free and
  candidate ties used another order; one Turkish order everywhere now.
- `fillText` filled a mark named after an `Object` member (`{constructor}`) with that member's
  source; only the values' own fields fill a mark now.

### Removed

- **The attendance source `lan`** (a phone on the local network; no local-network screens or
  devices in this version: D18, engine servis Ek A): `ATTENDANCE_SOURCES` is `manual`, `card`,
  `turnstile`, `file`, `sheet`, `import`.
- **The 1.0 resource kinds** `bay`, `cabin`, `station` and `equipment` (engine servis Ek A,
  "Genişleme istekleri: E6"; PAKETLER §5.2): `RESOURCE_KINDS` is `person`, `object`, `countable`.
  The service engine registers its `lift` and `team` (`resources.register`).
- **The extra-resource check** (engine servis Ek A: "ek kaynak denetimi"; E6):
  `appointments.checkCapacity`, `validateExtraNeeds`, `ExtraNeed`, `CapacityCheck`.
- **The half-hour appointment grid** (E6): `availability.slots`, `validateSlotQuery`, `SlotQuery`,
  `TimeSlot`, `DEFAULT_SLOT_MIN` and `fields.slotStep`. `availability.freeTimes` stays.
- **The regional term distribution** (engine servis Ek A: "Dönem dağıtımı"): `plan.distribute`,
  `distributeJobs`, `validateDistributionInput`, `MAX_DISTRIBUTION_DAYS`, `Distribution`,
  `DistributionInput`, `DistributionJobInput`, `DistributionJob`, `DistributionResource`,
  `Placement`, `Unplaced`.
- Sentences no code showed: `errors.PERIOD_CLOSED` (the write guard's own sentence is shown) and
  `fields.hoursRequired`.
- The `contract` step (`@handijit/program-tools`); the data contract's checks are the package's
  own unit tests.

[Unreleased]: https://github.com/handijit/domain-scheduling/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/handijit/domain-scheduling/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/handijit/domain-scheduling/releases/tag/v1.0.0
