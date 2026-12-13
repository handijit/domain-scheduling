import { DatabaseSync } from "node:sqlite";

import {
  migrateDataTables,
  migrateModule,
  moduleSchemaVersion,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  SCHEDULING_MODULE,
  SCHEDULING_SCHEMA_VERSION,
  SCHEDULING_TABLES,
} from "../../lib/sqlite";

describe("SCHEDULING_MODULE", () => {
  test("should declare the module an engine's migration chain takes, frozen", () => {
    expect(SCHEDULING_MODULE.name).toBe("scheduling");
    expect(SCHEDULING_MODULE.layer).toBe("domain");
    expect(SCHEDULING_MODULE.after).toEqual([]);
    expect(SCHEDULING_MODULE.tables).toEqual(Object.values(SCHEDULING_TABLES));
    expect(SCHEDULING_MODULE.steps).toHaveLength(SCHEDULING_SCHEMA_VERSION);
    expect(
      SCHEDULING_MODULE.tables.every((table) => table.prefix === "scheduling_")
    ).toBe(true);
    for (const part of [
      SCHEDULING_MODULE,
      SCHEDULING_MODULE.tables,
      SCHEDULING_MODULE.after,
    ])
      expect(Object.isFrozen(part)).toBe(true);
  });

  test("should bring a new file to the package's version with its steps", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(
      migrateModule(db, {
        name: SCHEDULING_MODULE.name,
        steps: SCHEDULING_MODULE.steps,
      })
    ).toEqual({ from: 0, to: SCHEDULING_SCHEMA_VERSION });
    expect(moduleSchemaVersion(db, "scheduling")).toBe(
      SCHEDULING_SCHEMA_VERSION
    );
    db.close();
  });
});
