import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";
import * as testing from "../lib/testing";

// The public surface of every entry, name for name (NPM_PACKAGE.md section 12): a name missing
// or added here is a breaking change or a new feature, never an accident.

const PURE_EXPORTS = [
  "APPOINTMENT_STATUSES",
  "ATTENDANCE_SOURCES",
  "ATTENDANCE_STATUSES",
  "CONFLICT_KINDS",
  "DEFAULT_OFFERS",
  "DEFAULT_SLOTS",
  "DEFAULT_STATUS_RULES",
  "HALF_DAY_RULES",
  "HOLIDAY_BEHAVIORS",
  "MARK_STATUSES",
  "MAX_DURATION_MIN",
  "MAX_GROUP_ENTRIES",
  "MAX_PREP_MIN",
  "MAX_RANGE_DAYS",
  "MAX_SERIES_OCCURRENCES",
  "MAX_SLOTS",
  "MAX_STRETCH_DAYS",
  "MAX_SLOT_DAYS",
  "OVERRIDE_EVENT",
  "RESOURCE_KINDS",
  "RESOURCE_STATUSES",
  "SCHEDULING_API_METHODS",
  "SCHEDULING_ERROR_REVIVERS",
  "SCHEDULING_EVENTS",
  "SCHEDULING_RECORD_TYPES",
  "SCHEDULING_TEXTS",
  "SCHEDULING_WRITE_METHODS",
  "SEAT_STATUSES",
  "SESSION_KINDS",
  "SESSION_STATUSES",
  "SchedulingError",
  "addMinutes",
  "availabilityOn",
  "calendarDay",
  "calendarHoursOnSql",
  "cancelledOnTime",
  "commonHours",
  "conflictMessage",
  "createSchedulingClient",
  "createSchedulingDispatcher",
  "daysOf",
  "describeConflict",
  "describeItem",
  "describeStretch",
  "earliestFit",
  "endOf",
  "fieldErrorsOf",
  "fillText",
  "flattenSchedulingApi",
  "freeOn",
  "hasErrors",
  "instantOfWall",
  "isSchedulingError",
  "isWallTime",
  "mergeSchedulingTexts",
  "minutesBetween",
  "minutesIn",
  "nestSchedulingClient",
  "offerExpiry",
  "overlaps",
  "peakUsage",
  "prepWithinGroup",
  "saturated",
  "schedulingError",
  "startOf",
  "suggestSlots",
  "uncovered",
  "validateAppointmentInput",
  "validateAvailabilityInput",
  "validateAwayInput",
  "validateCalendarExceptionInput",
  "validateCalendarInput",
  "validateCandidateQuery",
  "validatePlanGroupInput",
  "validatePlanInput",
  "validateRange",
  "validateResourceInput",
  "validateSeriesInput",
  "validateSessionInput",
  "validateSlotQuery",
  "validateStatusRuleInput",
  "wallOfInstant",
] as const;

const SQLITE_EXPORTS = [
  "SCHEDULING_MODULE",
  "SCHEDULING_SCHEMA_SQL",
  "SCHEDULING_SCHEMA_VERSION",
  "SCHEDULING_TABLES",
  "createSchedulingService",
  "migrateSchedulingSchema",
  "schedulingSchemaVersion",
  "staffResources",
] as const;

const TESTING_EXPORTS = ["asSchedulingClient"] as const;

describe("public entry points", () => {
  test("should expose exactly the documented surface of the pure entry", () => {
    expect(Object.keys(pure).sort()).toEqual([...PURE_EXPORTS].sort());
  });

  test("should expose exactly the documented surface of the sqlite entry", () => {
    expect(Object.keys(sqlite).sort()).toEqual([...SQLITE_EXPORTS].sort());
  });

  test("should expose exactly the documented surface of the testing entry", () => {
    expect(Object.keys(testing).sort()).toEqual([...TESTING_EXPORTS].sort());
  });

  test("should leave out what this version removed", () => {
    for (const name of [
      "DEFAULT_SLOT_MIN",
      "MAX_DISTRIBUTION_DAYS",
      "distributeJobs",
      "validateDistributionInput",
      "validateExtraNeeds",
    ])
      expect(Object.hasOwn(pure, name)).toBe(false);
    expect(Object.hasOwn(sqlite, "SCHEDULING_SCHEMA_V1_SQL")).toBe(false);
    // No local-network screens or devices in any program (ORTAK §14): no mark comes from one.
    expect(pure.ATTENDANCE_SOURCES).not.toContain("lan");
  });

  test("should list every bridged method once, reads before writes", () => {
    expect(new Set(pure.SCHEDULING_API_METHODS).size).toBe(
      pure.SCHEDULING_API_METHODS.length
    );
    expect(pure.SCHEDULING_WRITE_METHODS[0]).toBe("resources.save");
    expect(pure.SCHEDULING_WRITE_METHODS.at(-1)).toBe("rebuild");
    expect(pure.SCHEDULING_API_METHODS).not.toContain("availability.slots");
    expect(pure.SCHEDULING_API_METHODS).not.toContain(
      "appointments.checkCapacity"
    );
    expect(pure.SCHEDULING_API_METHODS).not.toContain("plan.distribute");
  });
});
