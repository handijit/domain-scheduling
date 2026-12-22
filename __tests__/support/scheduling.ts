import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

import type { Resource, ResourceId, SchedulingApi } from "../../lib/index";
import { isSchedulingError } from "../../lib/index";
import type {
  SchedulingEvent,
  SchedulingServiceOptions,
  SubjectMover,
} from "../../lib/sqlite";
import {
  createSchedulingService,
  migrateSchedulingSchema,
} from "../../lib/sqlite";

/** Thursday 12 November 2026, 10:00 in Istanbul. */
const NOW = Date.parse("2026-11-12T07:00:00.000Z");

/** A fresh database with data's tables and this module's. */
const openDb = (path = ":memory:"): DatabaseSync => {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migrateSchedulingSchema(db);
  return db;
};

/**
 * The service over a fresh database, a clock at `start` that moves 1 ms a read (or to where a
 * test sets it), signed in as `ayse`, its events collected. Countable resources read their count
 * from `counts` (by subject id), as `@handijitcom/domain-asset` would give it.
 */
const setup = (
  options: SchedulingServiceOptions = {},
  { path = ":memory:", start = NOW } = {}
) => {
  const db = openDb(path);
  let now = start;
  const data: DataContext = createDataContext(db, {
    now: () => (now += 1),
    actor: () => "ayse",
  });
  const events: SchedulingEvent[] = [];
  const counts = new Map<string, number>();
  const service: SchedulingApi & SubjectMover = createSchedulingService(data, {
    onEvent: (event) => events.push(event),
    resources: {
      // The service engine's lifts, a kind of its own (the module knows person, object, countable).
      lift: {},
      countable: {
        subjectTypes: ["asset.countable"],
        resolve: (_type, id) => (counts.has(id) ? { name: id } : null),
        capacity: (resource: Resource) =>
          counts.get(resource.subjectId as string) ?? 0,
      },
    },
    ...options,
  });
  /** Moves the clock to an instant (UTC text or milliseconds). */
  const setNow = (instant: string | number): void => {
    now = typeof instant === "number" ? instant : Date.parse(instant);
  };
  const resource = (
    name: string,
    kind = "person",
    extra: Partial<Parameters<SchedulingApi["resources"]["save"]>[0]> = {}
  ): ResourceId => service.resources.save({ kind, name, ...extra }).id;
  return { db, data, service, events, counts, setNow, resource };
};

/** The refusal a call throws, for its code, fields and details. */
const refusal = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (isSchedulingError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

/** A weekday-and-Saturday working calendar, 09:00–18:00 (13:00 on Saturday). */
const WEEK = {
  "1": [{ start: "09:00", end: "18:00" }],
  "2": [{ start: "09:00", end: "18:00" }],
  "3": [{ start: "09:00", end: "18:00" }],
  "4": [{ start: "09:00", end: "18:00" }],
  "5": [{ start: "09:00", end: "18:00" }],
  "6": [{ start: "09:00", end: "13:00" }],
};

export { NOW, openDb, refusal, setup, WEEK };
