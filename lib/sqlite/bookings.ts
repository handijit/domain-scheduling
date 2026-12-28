import type { SqlValue } from "@handijitcom/data/sqlite";
import {
  prepWithinGroup,
  SCHEDULING_EVENTS,
  SCHEDULING_RECORD_TYPES,
  validateAppointmentInput,
  validatePlanGroupInput,
  validatePlanInput,
} from "@handijitcom/domain-scheduling";
import type {
  Allocation,
  Appointment,
  AppointmentInput,
  AppointmentQuery,
  AppointmentStatus,
  Conflict,
  PlanEntry,
  PlanGroupInput,
  PlanInput,
  PlanQuery,
  RecordRef,
  SchedulingApi,
  WriteOptions,
} from "@handijitcom/domain-scheduling";

import { allocationsOf } from "./context";
import type { CheckRequest, Context, HeldResource, Holdings } from "./context";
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
        ctx.askPastDay([{ startsAt: input.startsAt, previous }], options);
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

    cancel: (id: string, why?: string): Appointment => {
      const reason = typeof why === "string" ? why.trim() : "";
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
            cancel_reason: reason === "" ? null : reason,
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
          reason,
        });
        return next;
      });
    },

    reopen: (
      id: string,
      version: number,
      options?: WriteOptions
    ): Appointment =>
      ctx.tx(() => {
        const previous = get(id);
        if (previous.status !== "cancelled")
          ctx.fail("notCancelled", {}, {}, { status: previous.status });
        // Its hours were free since: they are checked like a new booking's.
        const conflicts = conflictsOf(
          previous,
          id,
          ctx.holdResources(previous.resources)
        );
        const reason = ctx.settle(conflicts, options);
        const next = toAppointment(
          ctx.stores.appointment.update(id, ctx.versionOf(version), {
            status: "booked",
            cancel_reason: null,
            cancelled_at: null,
            override_reason: reason,
          })
        );
        ctx.guard({
          record: "appointment",
          op: "reopen",
          value: next,
          previous,
          session: null,
        });
        hold(next);
        ctx.journalOverride("scheduling_appointment", id, conflicts, reason);
        ctx.emit({
          type: SCHEDULING_EVENTS.appointmentReopened,
          appointmentId: id,
        });
        return next;
      }),

    remove: (id: string, version: number): Appointment =>
      ctx.tx(() => {
        const previous = get(id);
        ctx.guard({
          record: "appointment",
          op: "delete",
          value: previous,
          previous,
          session: null,
        });
        const removed = toAppointment(
          ctx.stores.appointment.remove(id, ctx.versionOf(version))
        );
        ctx.writeHoldings(APPOINTMENT, id, null);
        ctx.emit({
          type: SCHEDULING_EVENTS.appointmentRemoved,
          appointmentId: id,
        });
        return removed;
      }),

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
  const find = (id: string): PlanEntry | null => {
    const row = ctx.stores.plan.get(id);
    return row === undefined ? null : toPlanEntry(row);
  };
  const get = (id: string): PlanEntry =>
    ctx.found(find(id) ?? undefined, "plan");
  const conflictsOf = (
    input: PlanInput,
    id: string | null,
    held: readonly HeldResource[],
    group: RecordRef | null,
    among: Pick<CheckRequest, "pending" | "replacing"> = {}
  ): Conflict[] =>
    ctx.check({
      ownerType: PLAN,
      ownerId: id,
      stretch: { startsAt: input.startsAt, endsAt: input.endsAt },
      held,
      ...among,
      subject: {
        record: "plan",
        id,
        kind: null,
        branch: input.branch ?? null,
        groupType: group?.type ?? null,
        groupId: group?.id ?? null,
        capacity: null,
      },
    });
  const holdingsOf = (
    input: PlanInput,
    held: readonly HeldResource[]
  ): Holdings => ({
    resources: held.map(({ use }) => use),
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    branch: input.branch ?? null,
    title: input.title ?? null,
    groupName: null,
    status: "planned",
  });

  /** An entry checked and about to be written. */
  type Draft = {
    input: PlanInput;
    id: string;
    previous: PlanEntry | null;
    version: number;
    held: readonly HeldResource[];
    group: RecordRef | null;
    conflicts: readonly Conflict[];
  };
  /** Writes an entry past its checks; `reason` stays on it when it met something. */
  const write = (draft: Draft, reason: string | null): PlanEntry => {
    const { input, id, previous, held, group, conflicts } = draft;
    const holdings = holdingsOf(input, held);
    const values = {
      owner_type: input.ownerType,
      owner_id: input.ownerId,
      group_type: group?.type ?? null,
      group_id: group?.id ?? null,
      title: holdings.title,
      starts_at: holdings.startsAt,
      ends_at: holdings.endsAt,
      branch: holdings.branch,
      resources: holdings.resources,
      note: input.note ?? null,
      override_reason: reason,
    };
    ctx.guard({
      record: "plan",
      op: previous === null ? "insert" : "update",
      value: {
        ...input,
        id,
        groupType: values.group_type,
        groupId: values.group_id,
      },
      previous,
      session: null,
    });
    const entry = toPlanEntry(
      previous === null
        ? ctx.stores.plan.insert({ id, ...values })
        : ctx.stores.plan.update(id, draft.version, values)
    );
    ctx.writeHoldings(PLAN, id, holdings);
    ctx.journalOverride("scheduling_plan", id, conflicts, reason);
    return entry;
  };
  const take = (previous: PlanEntry, version: number): PlanEntry => {
    ctx.guard({
      record: "plan",
      op: "delete",
      value: previous,
      previous,
      session: null,
    });
    const entry = toPlanEntry(ctx.stores.plan.remove(previous.id, version));
    ctx.writeHoldings(PLAN, previous.id, null);
    return entry;
  };
  const groupOf = (entry: PlanEntry | null): RecordRef | null =>
    typeof entry?.groupType === "string"
      ? { type: entry.groupType, id: entry.groupId as string }
      : null;

  return {
    save: (input: PlanInput, options?: WriteOptions): PlanEntry => {
      ctx.invalid(validatePlanInput(input, ctx.texts.fields));
      return ctx.tx(() => {
        const previous = input.id === undefined ? null : get(input.id);
        const id = previous?.id ?? ctx.newId();
        ctx.askPastDay([{ startsAt: input.startsAt, previous }], options);
        const held = ctx.holdResources(input.resources);
        // An entry of a group changed by itself stays in it.
        const group = groupOf(previous);
        const conflicts = conflictsOf(input, id, held, group);
        const reason = ctx.settle(conflicts, options);
        const version = previous === null ? 0 : ctx.versionOf(input.version);
        return write(
          { input, id, previous, version, held, group, conflicts },
          reason
        );
      });
    },

    /**
     * A group's entries written together (an appointment's steps): each is checked beside the
     * others of the group and never against the entries they replace, then all are written, or
     * none. A refusal lists the conflicts of every entry.
     */
    saveGroup: (
      { group, entries }: PlanGroupInput,
      options?: WriteOptions
    ): PlanEntry[] => {
      ctx.invalid(validatePlanGroupInput({ group, entries }, ctx.texts.fields));
      return ctx.tx(() => {
        const left = ctx.stores.plan
          .list({
            where: "group_type = ? AND group_id = ?",
            params: [group.type, group.id],
            orderBy: "starts_at, id",
          })
          .map(toPlanEntry);
        const replacing = new Set<string>(left.map((entry) => entry.id));
        const pick = (
          fits: (entry: PlanEntry) => boolean
        ): PlanEntry | null => {
          const at = left.findIndex(fits);
          return at === -1 ? null : (left.splice(at, 1)[0] as PlanEntry);
        };
        // The entries named by id first, so an owner's match never takes one of them.
        const named = entries.map(({ id }, index): PlanEntry | null => {
          if (id === undefined) return null;
          const own = pick((entry) => entry.id === id);
          if (own !== null) return own;
          const alone = get(id);
          if (alone.groupType !== null)
            ctx.invalid({ [`entries.${index}.id`]: ctx.texts.fields.invalid });
          replacing.add(alone.id);
          return alone;
        });
        const pending: Allocation[] = [];
        const drafts = prepWithinGroup(entries).map((input, index): Draft => {
          const previous =
            named[index] ??
            pick(
              (entry) =>
                entry.ownerType === input.ownerType &&
                entry.ownerId === input.ownerId
            );
          const id = previous?.id ?? ctx.newId();
          const held = ctx.holdResources(input.resources);
          const conflicts = conflictsOf(input, id, held, group, {
            pending: [...pending],
            replacing,
          });
          pending.push(...allocationsOf(PLAN, id, holdingsOf(input, held)));
          const version =
            input.id === undefined
              ? (previous?.version ?? 0)
              : ctx.versionOf(input.version);
          return { input, id, previous, version, held, group, conflicts };
        });
        ctx.askPastDay(
          drafts.map(({ input, previous }) => ({
            startsAt: input.startsAt,
            previous,
          })),
          options
        );
        const reason = ctx.settle(
          drafts.flatMap((draft) => draft.conflicts),
          options
        );
        for (const entry of left) take(entry, entry.version);
        return drafts.map((draft) =>
          write(draft, draft.conflicts.length === 0 ? null : reason)
        );
      });
    },

    get,

    list: (query: PlanQuery = {}): PlanEntry[] => {
      const where = whereOf();
      if (query.ownerType !== undefined)
        where.add("owner_type = ?", query.ownerType);
      if (query.ownerId !== undefined) where.add("owner_id = ?", query.ownerId);
      if (query.groupType !== undefined)
        where.add("group_type = ?", query.groupType);
      if (query.groupId !== undefined) where.add("group_id = ?", query.groupId);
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
      ctx.tx(() => take(get(id), version)),

    check: (input: PlanInput): Conflict[] => {
      ctx.invalid(validatePlanInput(input, ctx.texts.fields));
      return conflictsOf(
        input,
        input.id ?? null,
        ctx.holdResources(input.resources),
        groupOf(input.id === undefined ? null : find(input.id))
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
          "SELECT * FROM scheduling_allocation WHERE starts_at >= ? AND starts_at < ? AND ends_at > ? ORDER BY starts_at, owner_id, resource_id",
          ctx.heldSince(stretch.startsAt),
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
