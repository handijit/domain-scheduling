#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, and loads every entry by
# its published name as an ES module and as CommonJS, then runs real work through each: the pure
# rules, a migrated file with a calendar, a lift and a mechanic booked and a conflict refused,
# and the bridge's test client. Run it after `npm run build`. Network access is needed for the
# peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/data@^2.0.0" "@handijitcom/date@^1.0.0" "@handijitcom/recurrence@^1.0.0" "@handijitcom/tr@^1.1.0" "@handijitcom/tr-codes@^1.0.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { addMinutes, calendarDay, isSchedulingError } from "@handijitcom/domain-scheduling";
import { createSchedulingService, migrateSchedulingSchema } from "@handijitcom/domain-scheduling/sqlite";
import { asSchedulingClient } from "@handijitcom/domain-scheduling/testing";

const eve = calendarDay({
  date: "2026-05-26",
  calendar: { id: "c", hours: { 2: [{ start: "09:00", end: "18:00" }] }, observeHolidays: true, halfDays: "holiday" },
  exception: null,
  holidays: [{ name: "Kurban Bayramı", halfDay: true }],
});
if (addMinutes("2026-11-16T23:30", 60) !== "2026-11-17T00:30" || eve.hours[0]?.end !== "13:00")
  throw new Error("ESM: the pure entry is broken");

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateSchedulingSchema(db);
const scheduling = createSchedulingService(createDataContext(db), { resources: { lift: {} } });
scheduling.calendar.save({ name: "Atölye", hours: { 1: [{ start: "09:00", end: "18:00" }] } });
const lift = scheduling.resources.save({ kind: "lift", name: "Lift 1" });
const mechanic = scheduling.resources.save({ kind: "person", name: "Usta Hasan" });
scheduling.appointments.save({
  startsAt: "2026-11-16T10:00",
  endsAt: "2026-11-16T11:30",
  resources: [{ resourceId: lift.id }, { resourceId: mechanic.id }],
  title: "34 ABC 123",
});
let refused;
try {
  scheduling.appointments.save({ startsAt: "2026-11-16T11:00", endsAt: "2026-11-16T12:00", resources: [{ resourceId: lift.id }] });
} catch (error) {
  refused = error;
}
const client = asSchedulingClient(scheduling);
if (
  !isSchedulingError(refused) ||
  refused.code !== "CONFLICT" ||
  refused.message !== "Lift 1 bu saatte dolu: Pazartesi 10:00–11:30 (16.11.2026), 34 ABC 123." ||
  (await client.resources.firstFree({ at: "2026-11-16T10:30", kind: "lift" }))[0]?.freeAt !== "2026-11-16T11:30"
)
  throw new Error("ESM: the sqlite and testing entries are broken");
db.close();
console.log("@handijitcom/domain-scheduling and its /sqlite, /testing entries: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { DatabaseSync } = require("node:sqlite");
const { createDataContext, migrateDataTables } = require("@handijitcom/data/sqlite");
const { SchedulingError, minutesBetween } = require("@handijitcom/domain-scheduling");
const { createSchedulingService, migrateSchedulingSchema, SCHEDULING_SCHEMA_VERSION } = require("@handijitcom/domain-scheduling/sqlite");
const { asSchedulingClient } = require("@handijitcom/domain-scheduling/testing");

if (minutesBetween("2026-03-29T01:00", "2026-03-29T05:00") !== 240 || new SchedulingError("x", "INVALID").name !== "SchedulingError")
  throw new Error("CJS: the pure entry is broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
if (migrateSchedulingSchema(db).to !== SCHEDULING_SCHEMA_VERSION) throw new Error("CJS: the sqlite entry is broken");
const scheduling = createSchedulingService(createDataContext(db));
const teacher = scheduling.resources.save({ kind: "person", name: "Öğretmen" });
const { created } = scheduling.sessions.saveSeries({
  kind: "group",
  durationMin: 60,
  resources: [{ resourceId: teacher.id }],
  rule: { schema: 1, frequency: "weekly", start: "2026-11-17", time: "18:00", end: { count: 3 } },
});
scheduling.attendance.enroll(created[0].id, "ali");
if (created.length !== 3 || scheduling.sessions.get(created[0].id).version !== 2 || typeof asSchedulingClient(scheduling).rebuild !== "function")
  throw new Error("CJS: the sqlite and testing entries are broken");
console.log("@handijitcom/domain-scheduling and its /sqlite, /testing entries: CJS OK");
JS

node esm.mjs
node cjs.cjs
