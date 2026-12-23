import {
  commonHours,
  daysOf,
  minutesBetween,
  minutesIn,
  peakUsage,
} from "@handijitcom/domain-scheduling";
import type { Occupancy, SchedulingApi } from "@handijitcom/domain-scheduling";

import { createAttendance } from "./attendance";
import { createAppointments, createPlan } from "./bookings";
import { createAvailability, createCalendar } from "./calendar";
import { createContext } from "./context";
import type { SchedulingHost, SchedulingServiceOptions } from "./context";
import { createResources } from "./resources";
import { toAllocation, toAppointment, toPlanEntry, toSession } from "./rows";
import { createSessions, sessionHoldings } from "./sessions";
import { createSlots } from "./slots";
import { createSubjectMover } from "./subject-move";
import type { SubjectMover } from "./subject-move";

/**
 * The module's service over the host's `@handijitcom/data` context (`createDataContext` in the
 * data process), or an engine context that carries one and its event bus (`@handijitcom/engine-kit`'s
 * `createEngineContext`), after `migrateDataTables` and `migrateSchedulingSchema` ran. Records go
 * through data's record store (common columns, the optimistic lock, soft delete, the folded
 * `search` text, the journal); every write runs in one transaction, nested in the host's when it
 * has one open, with its conflict check, its holdings on the board and its events inside it.
 * Refusals throw `SchedulingError` with a Turkish sentence, its code (data contract §10), the
 * fields to correct and its details (the reason; for a conflict, the conflicts); a stale `version`
 * throws data's `VERSION_CONFLICT`. A write of a record's parts (a calendar's days, a resource's
 * hours, a series' sessions, a session's participants) moves the record's `version` too.
 */
const createSchedulingService = (
  host: SchedulingHost,
  options: SchedulingServiceOptions = {}
): SchedulingApi & SubjectMover => {
  const ctx = createContext(host, options);
  const resources = createResources(ctx);
  const { attendance, statusRules, freeSlots } = createAttendance(ctx);

  const occupancy: SchedulingApi["occupancy"] = (query): Occupancy => {
    const stretch = ctx.stretchOf(query.from, query.to);
    const resource = resources.get(query.resource);
    const items = ctx
      .all(
        "SELECT * FROM scheduling_allocation WHERE resource_id = ? AND starts_at >= ? AND starts_at < ? AND ends_at > ? ORDER BY starts_at, owner_id",
        resource.id,
        ctx.heldSince(stretch.startsAt),
        stretch.endsAt,
        stretch.startsAt
      )
      .map(toAllocation);
    const clip = (startsAt: string, endsAt: string): number =>
      minutesBetween(
        startsAt > stretch.startsAt ? startsAt : stretch.startsAt,
        endsAt < stretch.endsAt ? endsAt : stretch.endsAt
      );
    const hours = ctx.hoursReader(resource);
    const openMin = daysOf(stretch.startsAt, stretch.endsAt).reduce(
      (sum, date) => {
        // The part of the stretch on this day, as a range of the day (`00:00` as an end: midnight).
        const start =
          stretch.startsAt.slice(0, 10) === date
            ? stretch.startsAt.slice(11)
            : "00:00";
        const end =
          stretch.endsAt.slice(0, 10) === date
            ? stretch.endsAt.slice(11)
            : "00:00";
        return (
          sum + minutesIn(commonHours(hours.openOn(date), [{ start, end }]))
        );
      },
      0
    );
    return {
      resourceId: resource.id,
      items,
      bookedMin: items.reduce(
        (sum, item) => sum + item.quantity * clip(item.startsAt, item.endsAt),
        0
      ),
      openMin,
      peak: peakUsage(items, stretch),
      capacity: ctx.capacityOf(resource),
    };
  };

  /** The derived holdings rebuilt from the records: after a sync package, or a repair. */
  const rebuild: SchedulingApi["rebuild"] = () =>
    ctx.tx(() => {
      ctx.run("DELETE FROM scheduling_allocation");
      for (const row of ctx.stores.appointment.list()) {
        const appointment = toAppointment(row);
        if (["booked", "arrived", "done"].includes(appointment.status))
          ctx.writeHoldings("scheduling.appointment", appointment.id, {
            resources: appointment.resources,
            startsAt: appointment.startsAt,
            endsAt: appointment.endsAt,
            branch: appointment.branch,
            title: appointment.title,
            groupName: null,
            status: appointment.status,
          });
      }
      for (const row of ctx.stores.session.list()) {
        const session = toSession(row);
        ctx.writeHoldings(
          "scheduling.session",
          session.id,
          sessionHoldings(session)
        );
      }
      for (const row of ctx.stores.plan.list()) {
        const entry = toPlanEntry(row);
        ctx.writeHoldings("scheduling.plan", entry.id, {
          resources: entry.resources,
          startsAt: entry.startsAt,
          endsAt: entry.endsAt,
          branch: entry.branch,
          title: entry.title,
          groupName: null,
          status: "planned",
        });
      }
      const counted = ctx.get<{ count: number }>(
        "SELECT COUNT(*) AS count FROM scheduling_allocation"
      ) as {
        count: number;
      };
      return { allocations: counted.count };
    });

  return {
    ...createSubjectMover(ctx),
    resources,
    availability: createAvailability(ctx),
    calendar: createCalendar(ctx),
    appointments: createAppointments(ctx),
    sessions: createSessions(ctx),
    plan: createPlan(ctx, resources.list),
    slots: createSlots(ctx, resources.list),
    attendance,
    statusRules,
    freeSlots,
    occupancy,
    rebuild,
  };
};

export { createSchedulingService };
