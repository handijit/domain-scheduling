import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import { columnsOf, createTableRegistry, DATA_TABLES } from "@handijitcom/data";
import {
  createDataContext,
  migrateDataTables,
  migrateModule,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  createSchedulingService,
  migrateSchedulingSchema,
  SCHEDULING_MODULE,
  SCHEDULING_SCHEMA_SQL,
  SCHEDULING_SCHEMA_VERSION,
  SCHEDULING_TABLES,
  schedulingSchemaVersion,
} from "../../lib/sqlite";

describe("the tables", () => {
  test("migrate once inside the host's transaction helper, and say their version", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(schedulingSchemaVersion(db)).toBe(0);
    const transaction = <T>(work: () => T): T => {
      db.exec("BEGIN");
      const result = work();
      db.exec("COMMIT");
      return result;
    };
    expect(migrateSchedulingSchema(db, { transaction })).toEqual({
      from: 0,
      to: SCHEDULING_SCHEMA_VERSION,
    });
    expect(migrateSchedulingSchema(db)).toEqual({ from: 4, to: 4 });
    expect(schedulingSchemaVersion(db)).toBe(4);
  });

  test("the declarations are the tables the migration makes, column for column", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migrateSchedulingSchema(db);
    for (const table of Object.values(SCHEDULING_TABLES)) {
      const columns = (
        db.prepare(`PRAGMA table_info(${table.name})`).all() as {
          name: string;
        }[]
      )
        .map((column) => column.name)
        .sort();
      expect(columns).toEqual(Object.keys(columnsOf(table)).sort());
    }
    const registry = createTableRegistry(
      ...Object.values(DATA_TABLES),
      ...Object.values(SCHEDULING_TABLES)
    );
    expect(registry.problems()).toEqual([]);
    expect(SCHEDULING_TABLES.allocation).toMatchObject({
      class: "derived",
      syncable: false,
    });
  });

  test("the released step never changes: files in use were made by it", () => {
    expect(SCHEDULING_MODULE.steps[0]).toBe(SCHEDULING_SCHEMA_SQL);
    expect(
      createHash("sha256").update(SCHEDULING_SCHEMA_SQL).digest("hex")
    ).toBe("24830f2efed5b7f84fd86e6c9e121a7c2bb65fda0cefafebbdcc80003490826a");
  });

  test("a file of version 1 with records moves on: the rows as they were, the new columns empty", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migrateModule(db, { name: "scheduling", steps: [SCHEDULING_SCHEMA_SQL] });
    // A service program's file: a technician, a planned work order, an appointment, and one whose
    // retired lift was taken out of it.
    const id = (n: number): string =>
      `0193a3c4-7e21-7a3b-9c4d-${String(n).padStart(12, "0")}`;
    const at = "'2026-11-01T08:00:00.000Z'";
    db.exec(`
      INSERT INTO scheduling_calendar (id, version, created_at, updated_at, name, branch_key, hours)
        VALUES ('${id(1)}', 1, ${at}, ${at}, 'Atölye', '', '{"1":[{"start":"09:00","end":"18:00"}]}');
      INSERT INTO scheduling_resource (id, version, created_at, updated_at, kind, name, name_sort, subject_type, subject_id, search)
        VALUES ('${id(2)}', 3, ${at}, ${at}, 'person', 'Hasan', 'hasan', 'employee.staff', 'p-1', 'hasan');
      INSERT INTO scheduling_plan (id, version, created_at, updated_at, owner_type, owner_id, title, starts_at, ends_at, resources)
        VALUES ('${id(3)}', 2, ${at}, ${at}, 'workorder.work_order', 'wo-1', '34 ABC 123', '2026-11-16T09:00', '2026-11-16T11:00', '[{"resourceId":"${id(2)}","quantity":1}]');
      INSERT INTO scheduling_appointment (id, version, created_at, updated_at, starts_at, ends_at, resources, search)
        VALUES ('${id(4)}', 1, ${at}, ${at}, '2026-11-16T13:00', '2026-11-16T14:00', '[{"resourceId":"${id(2)}","quantity":1}]', ''),
               ('${id(5)}', 1, ${at}, ${at}, '2026-11-16T15:00', '2026-11-16T16:00', '[]', '');
      INSERT INTO scheduling_allocation (owner_type, owner_id, resource_id, units, starts_at, ends_at, title, status)
        VALUES ('scheduling.plan', '${id(3)}', '${id(2)}', 1, '2026-11-16T09:00', '2026-11-16T11:00', '34 ABC 123', 'planned'),
               ('scheduling.appointment', '${id(4)}', '${id(2)}', 1, '2026-11-16T13:00', '2026-11-16T14:00', NULL, 'booked');
    `);
    const rows = (table: string) =>
      db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all();
    const before = {
      plan: rows("scheduling_plan"),
      allocation: rows("scheduling_allocation"),
      appointment: rows("scheduling_appointment"),
    };
    expect(migrateSchedulingSchema(db)).toEqual({ from: 1, to: 4 });
    const allocation = before.allocation.map((row) => ({
      ...row,
      prep_min: null,
    }));
    expect(rows("scheduling_plan")).toEqual(
      before.plan.map((row) => ({ ...row, group_type: null, group_id: null }))
    );
    expect(rows("scheduling_allocation")).toEqual(allocation);
    expect(rows("scheduling_appointment")).toEqual(before.appointment);

    const service = createSchedulingService(createDataContext(db));
    expect(service.calendar.list()).toMatchObject([{ forResources: false }]);
    expect(service.rebuild()).toEqual({ allocations: 2 });
    expect(rows("scheduling_allocation")).toEqual(allocation);
    const entry = service.plan.get(id(3));
    expect(entry).toMatchObject({ version: 2, groupType: null, groupId: null });
    expect(
      service.plan.save({ ...entry, id: entry.id, title: "34 ABC 124" }).version
    ).toBe(3);
    expect(service.appointments.get(id(5)).resources).toEqual([]);
  });

  test("a file of version 3 opens with no past hours made up: its days read the hours at hand", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migrateModule(db, {
      name: "scheduling",
      steps: SCHEDULING_MODULE.steps.slice(0, 3),
    });
    const id = "0193a3c4-7e21-7a3b-9c4d-000000000001";
    const at = "'2026-11-01T08:00:00.000Z'";
    db.exec(`INSERT INTO scheduling_calendar (id, version, created_at, updated_at, name, branch_key, observe_holidays, hours)
      VALUES ('${id}', 1, ${at}, ${at}, 'Salon', '', 0, '{"1":[{"start":"09:00","end":"18:00"}]}')`);
    expect(migrateSchedulingSchema(db)).toEqual({ from: 3, to: 4 });
    const past = () =>
      db
        .prepare("SELECT valid_to FROM scheduling_calendar_hours")
        .all()
        .map((row) => row["valid_to"]);
    expect(past()).toEqual([]);

    const service = createSchedulingService(
      createDataContext(db, {
        now: () => Date.parse("2026-12-01T09:00:00.000Z"),
      })
    );
    const monday = (date: string) =>
      service.calendar.days({ from: date, to: date })[0]?.hours;
    expect(monday("2026-11-16")).toEqual([{ start: "09:00", end: "18:00" }]);
    const calendar = service.calendar.get(id);
    expect(calendar.version).toBe(1);
    service.calendar.save({
      ...calendar,
      hours: { "1": [{ start: "10:00", end: "20:00" }] },
    });
    expect(past()).toEqual(["2026-11-30"]);
    expect(monday("2026-11-16")).toEqual([{ start: "09:00", end: "18:00" }]);
    expect(monday("2026-12-07")).toEqual([{ start: "10:00", end: "20:00" }]);
  });
});
