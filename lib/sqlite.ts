// The module over a program's node:sqlite file: table declarations, the migration and the
// service face. The list below IS the entry's public contract; this file holds no logic.
import type {
  GuardEvent,
  HolidayPort,
  RecurrencePort,
  SchedulingEvent,
  SchedulingHost,
  SchedulingServiceOptions,
  ScopePort,
  WriteGuard,
} from "./sqlite/context";
import {
  SCHEDULING_MODULE,
  migrateSchedulingSchema,
  SCHEDULING_SCHEMA_SQL,
  SCHEDULING_SCHEMA_VERSION,
  schedulingSchemaVersion,
} from "./sqlite/schema";
import type { MigrateSchedulingOptions } from "./sqlite/schema";
import { createSchedulingService } from "./sqlite/service";
import { SCHEDULING_TABLES } from "./sqlite/tables";

export {
  SCHEDULING_MODULE,
  createSchedulingService,
  migrateSchedulingSchema,
  SCHEDULING_SCHEMA_SQL,
  SCHEDULING_SCHEMA_VERSION,
  SCHEDULING_TABLES,
  schedulingSchemaVersion,
};
export type {
  GuardEvent,
  HolidayPort,
  MigrateSchedulingOptions,
  RecurrencePort,
  SchedulingEvent,
  SchedulingHost,
  SchedulingServiceOptions,
  ScopePort,
  WriteGuard,
};
