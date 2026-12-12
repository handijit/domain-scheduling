import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { isSchedulingError } from "../lib/index";
import {
  createSchedulingService,
  migrateSchedulingSchema,
} from "../lib/sqlite";

// The README's quick start, as written there.

describe("README quick start", () => {
  test("should book a lift and a mechanic and refuse a second booking of the lift", () => {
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
    let refusal: unknown;
    try {
      scheduling.appointments.save({
        startsAt: "2026-11-16T11:00",
        endsAt: "2026-11-16T12:00",
        resources: [{ resourceId: lift.id }],
      });
    } catch (error) {
      refusal = error;
    }
    expect(isSchedulingError(refusal) && refusal.code).toBe("CONFLICT");
    expect((refusal as Error).message).toBe(
      "Lift 1 bu saatte dolu: Pazartesi 10:00–11:30 (16.11.2026), 34 ABC 123."
    );
    expect(
      scheduling.resources.firstFree({
        at: "2026-11-16T10:30",
        kind: "lift",
      })[0]?.freeAt
    ).toBe("2026-11-16T11:30");
  });
});
