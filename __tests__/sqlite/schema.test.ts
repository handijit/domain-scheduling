import { DatabaseSync } from "node:sqlite";

import { columnsOf, createTableRegistry, DATA_TABLES } from "@handijitcom/data";
import { migrateDataTables } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  migrateSchedulingSchema,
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
    expect(migrateSchedulingSchema(db)).toEqual({ from: 1, to: 1 });
    expect(schedulingSchemaVersion(db)).toBe(1);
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
});
