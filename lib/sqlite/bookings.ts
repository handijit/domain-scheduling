import type { SqlValue } from "@handijitcom/data/sqlite";
import {
  SCHEDULING_EVENTS,
  SCHEDULING_RECORD_TYPES,
  validateAppointmentInput,
  validatePlanInput,
} from "@handijitcom/domain-scheduling";
import type {
  Appointment,
  AppointmentInput,
  AppointmentQuery,
  AppointmentStatus,
  Conflict,
  PlanEntry,
  PlanInput,
  PlanQuery,
  SchedulingApi,
  WriteOptions,
} from "@handijitcom/domain-scheduling";

import type { Context, HeldResource } from "./context";
import { toAllocation, toAppointment, toPlanEntry } from "./rows";

/** The statuses in which an appointment holds its resources. */
const HOLDING: readonly AppointmentStatus[] = ["booked", "arrived", "done"];
const APPOINTMENT = SCHEDULING_RECORD_TYPES.appointment;
const PLAN = SCHEDULING_RECORD_TYPES.plan;

/** A list query's condition, built clause by clause. */
type Where = {
  add: (clause: string, ...values: SqlValue[]) => void;
  build: () => { where?: string; params?: SqlValue[] };
};

/** The condition and parameters of a list query, built clause by clause. */
const whereOf = (): Where => {
  const clauses: string[] = [];
  const params: SqlValue[] = [];
  return {
    add: (clause: string, ...values: SqlValue[]) => {
      clauses.push(clause);
      params.push(...values);
    },
    build: () =>
      clauses.length === 0 ? {} : { where: clauses.join(" AND "), params },
  };
};

/** A record that holds a resource (its `resources` JSON). */
const HOLDS_RESOURCE =
  "EXISTS (SELECT 1 FROM json_each(resources) WHERE json_extract(value, '$.resourceId') = ?)";

/** Appointments: local wall-clock times over resources, checked on every one. */
const createAppointments = (ctx: Context): SchedulingApi["appointments"] => {
  const get = (id: string): Appointment =>
    toAppointment(ctx.found(ctx.stores.appointment.get(id), "appointment"));

  const conflictsOf = (
    input: AppointmentInput,
    id: string | null,
    held: readonly HeldResource[]
  ): Conflict[] =>
    ctx.check({
      ownerType: APPOINTMENT,
      ownerId: id,
      stretch: { startsAt: input.startsAt, endsAt: input.endsAt },
      held,
      subject: {
        record: "appointment",
        id,
        kind: null,
        branch: input.branch ?? null,
        groupType: null,
        groupId: null,
        capacity: null,
      },
    });

  const hold = (appointment: Appointment): void =>
    ctx.writeHoldings(
      APPOINTMENT,
      appointment.id,
      HOLDING.includes(appointment.status)
        ? {
            resources: appointment.resources,
            startsAt: appointment.startsAt,
            endsAt: appointment.endsAt,
            branch: appointment.branch,
            title: appointment.title,
            groupName: null,
            status: appointment.status,
          }
        : null
    );

  /** A change of an appointment that leaves its times and resources alone. */
  const change = (
    id: string,
    version: number,
    patch: Readonly<Record<string, unknown>>
  ): Appointment => {
    const previous = get(id);
    const next = toAppointment(
      ctx.stores.appointment.update(id, version, patch)
    );
    ctx.guard({
      record: "appointment",
      op: "update",
      value: next,
      previous,
      session: null,
    });
    hold(next);
    ctx.emit({
      type: SCHEDULING_EVENTS.appointmentSaved,
      appointmentId: next.id,
    });
    return next;
  };

  return {
    save: (input: AppointmentInput, options?: WriteOptions): Appointment => {
      ctx.invalid(validateAppointmentInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const previous = input.id === undefined ? null : get(input.id);
        const id = previous?.id ?? ctx.newId();
        const status = previous?.status ?? "booked";
        const held = ctx.holdResources(input.resources);
        const conflicts = HOLDING.includes(status)
          ? conflictsOf(input, id, held)
          : [];
        const reason = ctx.settle(conflicts, options);
        const values = {
          starts_at: input.startsAt,
          ends_at: input.endsAt,
          title: input.title ?? null,
          account_id: input.accountId ?? null,
          subject_type: input.subjectType ?? null,
          subject_id: input.subjectId ?? null,
          branch: input.branch ?? null,
          resources: held.map(({ use }) => use),
          note: input.note ?? null,
          override_reason: reason,
        };
        ctx.guard({
          record: "appointment",
          op: previous === null ? "insert" : "update",
          value: { ...input, id, status },
          previous,
          session: null,
        });
        const appointment = toAppointment(
          previous === null
            ? ctx.stores.appointment.insert({
                id,
                ...values,
                status,
                created_by: ctx.data.actor(),
              })
            : ctx.stores.appointment.update(
                id,
                ctx.versionOf(input.version),
                values
              )
        );
        hold(appointment);
        ctx.journalOverride("scheduling_appointment", id, conflicts, reason);
        ctx.emit({
          type: SCHEDULING_EVENTS.appointmentSaved,
          appointmentId: id,
        });
        return appointment;
      });
    },

    get,

    list: (query: AppointmentQuery = {}): Appointment[] => {
      const where = whereOf();
      if (query.from !== undefined || query.to !== undefined) {
        const stretch = ctx.stretchOf(query.from, query.to);
        where.add(
          "starts_at < ? AND ends_at > ?",
          stretch.endsAt,
          stretch.startsAt
        );
      }
      if (query.resourceId !== undefined)
        where.add(HOLDS_RESOURCE, query.resourceId);
      if (query.accountId !== undefined)
        where.add("account_id = ?", query.accountId);
      if (query.subjectType !== undefined)
        where.add("subject_type = ?", query.subjectType);
      if (query.subjectId !== undefined)
        where.add("subject_id = ?", query.subjectId);
      if (query.status !== undefined) where.add("status = ?", query.status);
      if (query.branch !== undefined) where.add("branch IS ?", query.branch);
      return ctx.stores.appointment
        .list({ ...where.build(), orderBy: "starts_at, id" })
        .map(toAppointment);
    },

    setStatus: (id, version, status) => {
      if (!(HOLDING as readonly string[]).concat("no_show").includes(status))
        ctx.invalid({ status: ctx.texts.fields.invalid });
      return ctx.tx(() => {
        const previous = get(id);
        if (previous.status === "cancelled")
          ctx.fail(
            "notCancellable",
            { status: previous.status },
            {},
            { status: previous.status }
          );
        // Holding again (a no-show taken back) is checked like a new booking.
        if (!HOLDING.includes(previous.status) && HOLDING.includes(status))
          ctx.settle(
            conflictsOf(
              previous,
              previous.id,
              ctx.holdResources(previous.resources)
            ),
            undefined
          );
        return change(id, version, { status });
      });
    },

    link: (id, version, link, options = {}) => {
      if (
        typeof link?.type !== "string" ||
        link.type === "" ||
        typeof link.id !== "string" ||
        link.id === ""
      )
        ctx.invalid({ link: ctx.texts.fields.required });
      return ctx.tx(() => {
        const previous = get(id);
        if (previous.status === "cancelled")
          ctx.fail(
            "notCancellable",
            { status: previous.status },
            {},
            { status: previous.status }
          );
        const arrive = (options.arrive ?? true) && previous.status === "booked";
        return change(id, version, {
          link_type: link.type,
          link_id: link.id,
          ...(arrive ? { status: "arrived" } : {}),
        });
      });
    },

    cancel: (id: string, reason: string): Appointment => {
      if (typeof reason !== "string" || reason.trim() === "")
        ctx.invalid({ reason: ctx.texts.fields.reasonRequired });
      return ctx.tx(() => {
        const previous = get(id);
        if (previous.status !== "booked" && previous.status !== "arrived")
          ctx.fail(
            "notCancellable",
            { status: previous.status },
            {},
            { status: previous.status }
          );
        const next = toAppointment(
          ctx.stores.appointment.update(id, previous.version, {
            status: "cancelled",
            cancel_reason: reason.trim(),
            cancelled_at: ctx.data.now(),
          })
        );
        ctx.guard({
          record: "appointment",
          op: "cancel",
          value: next,
          previous,
          session: null,
        });
        hold(next);
        ctx.emit({
          type: SCHEDULING_EVENTS.appointmentCancelled,
          appointmentId: id,
          reason: reason.trim(),
        });
        return next;
      });
    },

    check: (input: AppointmentInput): Conflict[] => {
      ctx.invalid(validateAppointmentInput(input, ctx.texts.fields));
      return conflictsOf(
        input,
        input.id ?? null,
        ctx.holdResources(input.resources)
      );
    },
  };
};

/** The resource plan: engines' records on resources, and the board. */
const createPlan = (
  ctx: Context,
  listResources: SchedulingApi["resources"]["list"]
): SchedulingApi["plan"] => {
  const get = (id: string): PlanEntry =>
    toPlanEntry(ctx.found(ctx.stores.plan.get(id), "plan"));
  const conflictsOf = (
    input: PlanInput,
    id: string | null,
    held: readonly HeldResource[]
  ): Conflict[] =>
    ctx.check({
      ownerType: PLAN,
      ownerId: id,
      stretch: { startsAt: input.startsAt, endsAt: input.endsAt },
      held,
      subject: {
        record: "plan",
        id,
        kind: null,
        branch: input.branch ?? null,
        groupType: null,
        groupId: null,
        capacity: null,
      },
    });

  return {
    save: (input: PlanInput, options?: WriteOptions): PlanEntry => {
      ctx.invalid(validatePlanInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const previous = input.id === undefined ? null : get(input.id);
        const id = previous?.id ?? ctx.newId();
        const held = ctx.holdResources(input.resources);
        const conflicts = conflictsOf(input, id, held);
        const reason = ctx.settle(conflicts, options);
        const values = {
          owner_type: input.ownerType,
          owner_id: input.ownerId,
          title: input.title ?? null,
          starts_at: input.startsAt,
          ends_at: input.endsAt,
          branch: input.branch ?? null,
          resources: held.map(({ use }) => use),
          note: input.note ?? null,
          override_reason: reason,
        };
        ctx.guard({
          record: "plan",
          op: previous === null ? "insert" : "update",
          value: { ...input, id },
          previous,
          session: null,
        });
        const entry = toPlanEntry(
          previous === null
            ? ctx.stores.plan.insert({ id, ...values })
            : ctx.stores.plan.update(id, ctx.versionOf(input.version), values)
        );
        ctx.writeHoldings(PLAN, id, {
          resources: entry.resources,
          startsAt: entry.startsAt,
          endsAt: entry.endsAt,
          branch: entry.branch,
          title: entry.title,
          groupName: null,
          status: "planned",
        });
        ctx.journalOverride("scheduling_plan", id, conflicts, reason);
        return entry;
      });
    },

    get,

    list: (query: PlanQuery = {}): PlanEntry[] => {
      const where = whereOf();
      if (query.ownerType !== undefined)
        where.add("owner_type = ?", query.ownerType);
      if (query.ownerId !== undefined) where.add("owner_id = ?", query.ownerId);
      if (query.resourceId !== undefined)
        where.add(HOLDS_RESOURCE, query.resourceId);
      if (query.from !== undefined || query.to !== undefined) {
        const stretch = ctx.stretchOf(query.from, query.to);
        where.add(
          "starts_at < ? AND ends_at > ?",
          stretch.endsAt,
          stretch.startsAt
        );
      }
      return ctx.stores.plan
        .list({ ...where.build(), orderBy: "starts_at, id" })
        .map(toPlanEntry);
    },

    remove: (id: string, version: number): PlanEntry =>
      ctx.tx(() => {
        const previous = get(id);
        ctx.guard({
          record: "plan",
          op: "delete",
          value: previous,
          previous,
          session: null,
        });
        const entry = toPlanEntry(ctx.stores.plan.remove(id, version));
        ctx.writeHoldings(PLAN, id, null);
        return entry;
      }),

    check: (input: PlanInput): Conflict[] => {
      ctx.invalid(validatePlanInput(input, ctx.texts.fields));
      return conflictsOf(
        input,
        input.id ?? null,
        ctx.holdResources(input.resources)
      );
    },

    board: (query) => {
      const stretch = ctx.stretchOf(query.from, query.to);
      const wanted =
        query.resourceIds === undefined
          ? null
          : new Set<string>(query.resourceIds);
      const resources = listResources({
        ...(query.kind === undefined ? {} : { kind: query.kind }),
        ...(query.branch === undefined ? {} : { branch: query.branch }),
      }).filter((resource) => wanted === null || wanted.has(resource.id));
      const shown = new Set<string>(resources.map((resource) => resource.id));
      const items = ctx
        .all(
          "SELECT * FROM scheduling_allocation WHERE starts_at < ? AND ends_at > ? ORDER BY starts_at, owner_id, resource_id",
          stretch.endsAt,
          stretch.startsAt
        )
        .filter((row) => shown.has(row.resource_id as string))
        .map(toAllocation);
      return { resources, items };
    },
  };
};

export { createAppointments, createPlan, whereOf, HOLDS_RESOURCE };
