import {
  COMMON_COLUMNS_SQL,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type { SqlConnection, Transaction } from "@handijitcom/data/sqlite";

import { SCHEDULING_TABLES } from "./tables";

const WALL = (column: string): string => `CHECK (length(${column}) = 16)`;
const TIME = (column: string): string =>
  `CHECK (${column} IS NULL OR length(${column}) = 5)`;
const BOOL = (column: string): string => `CHECK (${column} IN (0, 1))`;
/** The count of the writes that changed only a record's parts (they move its `version`). */
const PARTS =
  "parts_changes INTEGER NOT NULL DEFAULT 0 CHECK (parts_changes >= 0)";

/**
 * The module's first step, as released: files in use were made by it, so it never changes (a later
 * column is a step of its own).
 *
 * - Main tables carry the common columns (data contract §3): a UUIDv7 `id`, `version` (the
 *   optimistic lock only), ISO 8601 `created_at` and `updated_at`, and `deleted_at`. Unique keys
 *   hold among live rows only, on declared business keys: a branch's calendar (`branch_key`,
 *   empty for the company's), a calendar's day (`exception_key`), a series' occurrence
 *   (`occurrence_key`), a session's participant (`attendance_key`, the session and the person)
 *   and a status's rule (`status`).
 * - Wall-clock times are `YYYY-MM-DDTHH:MM` and times of day `HH:MM` on the company's clock,
 *   never UTC (data contract §5). A record's resources are JSON
 *   (`[{ "resourceId", "quantity" }]`), so a record and what it holds change together.
 * - A resource's `name_sort` is its name's Turkish sort key (`@handijitcom/tr`'s `sortKeyTr`):
 *   resources list in `(sort_order, name_sort, id)` order (data contract §6).
 * - A calendar, a resource, a series and a session count the writes of their parts (days, hours,
 *   sessions, participants) in `parts_changes`, so such a write moves their `version`.
 * - `scheduling_allocation` is derived (data contract §2): one row per record and resource with
 *   the record's stretch, rewritten with the record and rebuilt from the records after a sync
 *   package (`rebuild`); the conflict check and the board read it by resource and time.
 */
const SCHEDULING_SCHEMA_SQL = `
CREATE TABLE scheduling_calendar (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  branch TEXT,
  branch_key TEXT NOT NULL,
  hours TEXT NOT NULL DEFAULT '{}',
  observe_holidays INTEGER NOT NULL DEFAULT 1 ${BOOL("observe_holidays")},
  half_days TEXT NOT NULL DEFAULT 'holiday' CHECK (half_days IN ('workday', 'holiday')),
  note TEXT,
  ${PARTS}
);
CREATE UNIQUE INDEX scheduling_calendar_branch_idx
  ON scheduling_calendar (branch_key) WHERE deleted_at IS NULL;

CREATE TABLE scheduling_calendar_exception (
  ${COMMON_COLUMNS_SQL},
  calendar_id TEXT NOT NULL REFERENCES scheduling_calendar (id),
  date TEXT NOT NULL CHECK (length(date) = 10),
  exception_key TEXT NOT NULL,
  hours TEXT NOT NULL DEFAULT '[]',
  name TEXT,
  half_day INTEGER NOT NULL DEFAULT 0 ${BOOL("half_day")},
  behavior TEXT NOT NULL DEFAULT 'shift' CHECK (behavior IN ('shift', 'skip', 'work'))
);
CREATE UNIQUE INDEX scheduling_calendar_exception_key_idx
  ON scheduling_calendar_exception (exception_key) WHERE deleted_at IS NULL;

CREATE TABLE scheduling_resource (
  ${COMMON_COLUMNS_SQL},
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  name_sort TEXT NOT NULL DEFAULT '',
  code TEXT,
  subject_type TEXT,
  subject_id TEXT,
  skills TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'in_service' CHECK (status IN ('in_service', 'broken')),
  branch TEXT,
  region TEXT,
  calendar_id TEXT REFERENCES scheduling_calendar (id),
  daily_capacity_min INTEGER CHECK (daily_capacity_min IS NULL OR daily_capacity_min BETWEEN 1 AND 1440),
  attributes TEXT NOT NULL DEFAULT '{}',
  sort_order INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  ${PARTS},
  ${SEARCH_COLUMN_SQL},
  CHECK ((subject_type IS NULL) = (subject_id IS NULL))
);
CREATE INDEX scheduling_resource_kind_idx ON scheduling_resource (kind) WHERE deleted_at IS NULL;
CREATE INDEX scheduling_resource_order_idx
  ON scheduling_resource (sort_order, name_sort, id) WHERE deleted_at IS NULL;
CREATE INDEX scheduling_resource_subject_idx
  ON scheduling_resource (subject_type, subject_id) WHERE deleted_at IS NULL;

CREATE TABLE scheduling_availability (
  ${COMMON_COLUMNS_SQL},
  resource_id TEXT NOT NULL REFERENCES scheduling_resource (id),
  weekday INTEGER CHECK (weekday IS NULL OR weekday BETWEEN 1 AND 7),
  date TEXT CHECK (date IS NULL OR length(date) = 10),
  starts_at TEXT ${TIME("starts_at")},
  ends_at TEXT ${TIME("ends_at")},
  available INTEGER NOT NULL DEFAULT 1 ${BOOL("available")},
  valid_from TEXT,
  valid_to TEXT,
  note TEXT,
  CHECK ((weekday IS NULL) <> (date IS NULL))
);
CREATE INDEX scheduling_availability_resource_idx
  ON scheduling_availability (resource_id) WHERE deleted_at IS NULL;

CREATE TABLE scheduling_series (
  ${COMMON_COLUMNS_SQL},
  rule TEXT NOT NULL,
  until_date TEXT NOT NULL CHECK (length(until_date) = 10),
  kind TEXT NOT NULL,
  title TEXT,
  group_type TEXT,
  group_id TEXT,
  group_name TEXT,
  duration_min INTEGER NOT NULL CHECK (duration_min > 0),
  capacity INTEGER CHECK (capacity IS NULL OR capacity >= 0),
  branch TEXT,
  resources TEXT NOT NULL DEFAULT '[]',
  cancel_window_min INTEGER CHECK (cancel_window_min IS NULL OR cancel_window_min >= 0),
  note TEXT,
  override_reason TEXT,
  ${PARTS},
  ${SEARCH_COLUMN_SQL}
);

CREATE TABLE scheduling_session (
  ${COMMON_COLUMNS_SQL},
  series_id TEXT REFERENCES scheduling_series (id),
  occurrence_key TEXT,
  detached INTEGER NOT NULL DEFAULT 0 ${BOOL("detached")},
  kind TEXT NOT NULL,
  title TEXT,
  group_type TEXT,
  group_id TEXT,
  group_name TEXT,
  starts_at TEXT NOT NULL ${WALL("starts_at")},
  duration_min INTEGER NOT NULL CHECK (duration_min > 0),
  capacity INTEGER CHECK (capacity IS NULL OR capacity >= 0),
  branch TEXT,
  resources TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'cancelled')),
  cancel_window_min INTEGER CHECK (cancel_window_min IS NULL OR cancel_window_min >= 0),
  cancel_reason TEXT,
  cancelled_at TEXT,
  attendance_closed_at TEXT,
  note TEXT,
  override_reason TEXT,
  ${PARTS},
  ${SEARCH_COLUMN_SQL}
);
CREATE UNIQUE INDEX scheduling_session_occurrence_idx
  ON scheduling_session (occurrence_key) WHERE occurrence_key IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX scheduling_session_start_idx ON scheduling_session (starts_at) WHERE deleted_at IS NULL;
CREATE INDEX scheduling_session_group_idx
  ON scheduling_session (group_type, group_id, starts_at) WHERE deleted_at IS NULL;

CREATE TABLE scheduling_appointment (
  ${COMMON_COLUMNS_SQL},
  starts_at TEXT NOT NULL ${WALL("starts_at")},
  ends_at TEXT NOT NULL ${WALL("ends_at")},
  status TEXT NOT NULL DEFAULT 'booked'
    CHECK (status IN ('booked', 'arrived', 'done', 'no_show', 'cancelled')),
  title TEXT,
  account_id TEXT,
  subject_type TEXT,
  subject_id TEXT,
  link_type TEXT,
  link_id TEXT,
  branch TEXT,
  resources TEXT NOT NULL DEFAULT '[]',
  note TEXT,
  cancel_reason TEXT,
  cancelled_at TEXT,
  override_reason TEXT,
  created_by TEXT,
  ${SEARCH_COLUMN_SQL},
  CHECK (ends_at > starts_at)
);
CREATE INDEX scheduling_appointment_start_idx
  ON scheduling_appointment (starts_at) WHERE deleted_at IS NULL;
CREATE INDEX scheduling_appointment_account_idx
  ON scheduling_appointment (account_id) WHERE deleted_at IS NULL;

CREATE TABLE scheduling_plan (
  ${COMMON_COLUMNS_SQL},
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  title TEXT,
  starts_at TEXT NOT NULL ${WALL("starts_at")},
  ends_at TEXT NOT NULL ${WALL("ends_at")},
  branch TEXT,
  resources TEXT NOT NULL DEFAULT '[]',
  note TEXT,
  override_reason TEXT,
  CHECK (ends_at > starts_at)
);
CREATE INDEX scheduling_plan_owner_idx
  ON scheduling_plan (owner_type, owner_id) WHERE deleted_at IS NULL;

CREATE TABLE scheduling_attendance (
  ${COMMON_COLUMNS_SQL},
  session_id TEXT NOT NULL REFERENCES scheduling_session (id),
  contact_id TEXT NOT NULL,
  attendance_key TEXT NOT NULL,
  status TEXT NOT NULL,
  waitlist_no INTEGER CHECK (waitlist_no IS NULL OR waitlist_no > 0),
  offered_at TEXT,
  offer_expires_at TEXT,
  marked_at TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  makeup INTEGER NOT NULL DEFAULT 0 ${BOOL("makeup")},
  note TEXT
);
CREATE UNIQUE INDEX scheduling_attendance_key_idx
  ON scheduling_attendance (attendance_key) WHERE deleted_at IS NULL;
CREATE INDEX scheduling_attendance_session_idx
  ON scheduling_attendance (session_id) WHERE deleted_at IS NULL;
CREATE INDEX scheduling_attendance_contact_idx
  ON scheduling_attendance (contact_id) WHERE deleted_at IS NULL;
CREATE INDEX scheduling_attendance_offer_idx
  ON scheduling_attendance (offer_expires_at) WHERE status = 'offered' AND deleted_at IS NULL;

CREATE TABLE scheduling_status_rule (
  ${COMMON_COLUMNS_SQL},
  status TEXT NOT NULL,
  deducts INTEGER NOT NULL DEFAULT 0 ${BOOL("deducts")},
  counts_absence INTEGER NOT NULL DEFAULT 0 ${BOOL("counts_absence")},
  notifies INTEGER NOT NULL DEFAULT 0 ${BOOL("notifies")},
  grants_makeup INTEGER NOT NULL DEFAULT 0 ${BOOL("grants_makeup")},
  counts_for_pay INTEGER NOT NULL DEFAULT 0 ${BOOL("counts_for_pay")},
  notify_delay_min INTEGER NOT NULL DEFAULT 0 CHECK (notify_delay_min >= 0)
);
CREATE UNIQUE INDEX scheduling_status_rule_status_idx
  ON scheduling_status_rule (status) WHERE deleted_at IS NULL;

CREATE TABLE scheduling_allocation (
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  units INTEGER NOT NULL CHECK (units > 0),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  branch TEXT,
  title TEXT,
  group_name TEXT,
  status TEXT NOT NULL,
  PRIMARY KEY (owner_type, owner_id, resource_id)
);
CREATE INDEX scheduling_allocation_resource_idx
  ON scheduling_allocation (resource_id, starts_at);
CREATE INDEX scheduling_allocation_start_idx ON scheduling_allocation (starts_at);
`;

/**
 * The second step, columns that stay empty on every row there is: the group a plan entry was saved
 * with (`plan.saveGroup`) and the preparation inside a holding.
 */
const GROUP_AND_PREP_SQL = `
ALTER TABLE scheduling_plan ADD COLUMN group_type TEXT;
ALTER TABLE scheduling_plan ADD COLUMN group_id TEXT;
CREATE INDEX scheduling_plan_group_idx
  ON scheduling_plan (group_type, group_id) WHERE group_id IS NOT NULL AND deleted_at IS NULL;
ALTER TABLE scheduling_allocation ADD COLUMN prep_min INTEGER;
`;

/**
 * The third step: how long a holding lasts, in days, by an index. A read of some days starts as far
 * back as the longest holding there is, not at the first year's.
 */
const HOLDING_LENGTH_SQL = "julianday(ends_at) - julianday(starts_at)";
const LENGTH_INDEX_SQL = `
CREATE INDEX scheduling_allocation_length_idx ON scheduling_allocation (${HOLDING_LENGTH_SQL});
`;

/**
 * The fourth step: the hours a calendar kept until a change of them, each to the last day it was in
 * force (`valid_to`). It starts empty: what the hours were before it is not known.
 */
const PAST_HOURS_SQL = `
CREATE TABLE scheduling_calendar_hours (
  ${COMMON_COLUMNS_SQL},
  calendar_id TEXT NOT NULL REFERENCES scheduling_calendar (id),
  valid_to TEXT NOT NULL CHECK (length(valid_to) = 10),
  hours_key TEXT NOT NULL,
  hours TEXT NOT NULL
);
CREATE UNIQUE INDEX scheduling_calendar_hours_key_idx
  ON scheduling_calendar_hours (hours_key) WHERE deleted_at IS NULL;
CREATE INDEX scheduling_calendar_hours_day_idx
  ON scheduling_calendar_hours (calendar_id, valid_to) WHERE deleted_at IS NULL;
`;

/** The version this package's service expects. */
const SCHEDULING_SCHEMA_VERSION = 4;

/** The steps, in order. */
const STEPS: readonly string[] = [
  SCHEDULING_SCHEMA_SQL,
  GROUP_AND_PREP_SQL,
  LENGTH_INDEX_SQL,
  PAST_HOURS_SQL,
];

/** Options of `migrateSchedulingSchema`. */
type MigrateSchedulingOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the module's tables to `SCHEDULING_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (`migrateModule`, version in `scheduling_schema`), inside one transaction.
 * Idempotent. Call it from a step of the host's migration chain after `migrateDataTables`. A
 * database newer than this package throws data's `SchemaTooNewError` instead of being changed.
 */
const migrateSchedulingSchema = (
  db: SqlConnection,
  { transaction }: MigrateSchedulingOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "scheduling",
    steps: STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/** The version of the module's tables in `db` (0: none). Reads only. */
const schedulingSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "scheduling");

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`, ORTAK §8): every engine declares it from here, so its name, layer, tables
 * and steps never drift between engines. It references no other module's tables (`after` is
 * empty).
 */
const SCHEDULING_MODULE = Object.freeze({
  name: "scheduling",
  layer: "domain",
  tables: Object.freeze(Object.values(SCHEDULING_TABLES)),
  steps: STEPS,
  after: Object.freeze([]),
} as const);

export {
  HOLDING_LENGTH_SQL,
  SCHEDULING_MODULE,
  migrateSchedulingSchema,
  SCHEDULING_SCHEMA_SQL,
  SCHEDULING_SCHEMA_VERSION,
  schedulingSchemaVersion,
};
export type { MigrateSchedulingOptions };
