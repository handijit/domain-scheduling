import {
  addMinutes,
  daysOf,
  MAX_DURATION_MIN,
  MAX_PREP_MIN,
  SCHEDULING_RECORD_TYPES,
  suggestSlots,
  validateSlotQuery,
} from "@handijitcom/domain-scheduling";
import type {
  RecordRef,
  Resource,
  ResourceUse,
  SchedulingApi,
  SlotNeed,
  SlotQuery,
  SlotResource,
  SlotSuggestion,
  Stretch,
  TimeRange,
} from "@handijitcom/domain-scheduling";

import { COUNTABLE } from "./context";
import type { Context } from "./context";
import { toAllocation } from "./rows";

const PLAN = SCHEDULING_RECORD_TYPES.plan;

/** A day's range as wall times (`00:00` as an end: the next day's). */
const stretchOn = (date: string, { start, end }: TimeRange): Stretch => ({
  startsAt: `${date}T${start}`,
  endsAt:
    end === "00:00" ? addMinutes(`${date}T00:00`, 1440) : `${date}T${end}`,
});

/** When steps over several resources can be booked. */
const createSlots = (
  ctx: Context,
  listResources: SchedulingApi["resources"]["list"]
): SchedulingApi["slots"] => {
  /** The resources that fit a need's filters, among those in service. */
  const fitting = (
    { resourceIds, kind, skills = [] }: SlotNeed,
    resources: readonly Resource[]
  ): Resource[] => {
    const ids = resourceIds === undefined ? null : new Set<string>(resourceIds);
    return resources.filter(
      (resource) =>
        (ids === null || ids.has(resource.id)) &&
        (kind === undefined || resource.kind === kind) &&
        skills.every((skill) => resource.skills.includes(skill))
    );
  };

  /** The records whose holdings do not count: those of the booking being moved. */
  const movedBy = (
    group: RecordRef | undefined,
    owner: RecordRef | undefined
  ): Set<string> =>
    new Set([
      ...(owner === undefined ? [] : [`${owner.type}|${owner.id}`]),
      ...(group === undefined
        ? []
        : ctx
            .all<{ id: string }>(
              "SELECT id FROM scheduling_plan WHERE group_type = ? AND group_id = ? AND deleted_at IS NULL",
              group.type,
              group.id
            )
            .map(({ id }) => `${PLAN}|${id}`)),
    ]);

  /** A resource's open hours and holdings over the days searched. */
  const read = (
    resource: Resource,
    stretch: Stretch,
    days: Map<string, TimeRange[]>,
    moved: ReadonlySet<string>
  ): SlotResource => {
    const hours = ctx.hoursReader(resource, days);
    return {
      id: resource.id,
      // As the conflict check reads it: a unit resource takes one record whatever its count says.
      capacity:
        resource.kind === COUNTABLE
          ? ctx.capacityOf(resource)
          : Math.max(1, ctx.capacityOf(resource)),
      open: daysOf(stretch.startsAt, stretch.endsAt).flatMap((date) =>
        hours.openOn(date).map((range) => stretchOn(date, range))
      ),
      // No holding is longer than a record and its preparation, so the years before the days
      // searched are never read; a preparation after the last step may run past them.
      holdings: ctx
        .all(
          "SELECT * FROM scheduling_allocation WHERE resource_id = ? AND starts_at >= ? AND starts_at < ? AND ends_at > ?",
          resource.id,
          addMinutes(stretch.startsAt, -(MAX_DURATION_MIN + MAX_PREP_MIN)),
          addMinutes(stretch.endsAt, MAX_PREP_MIN),
          stretch.startsAt
        )
        .map(toAllocation)
        .filter((each) => !moved.has(`${each.ownerType}|${each.ownerId}`)),
    };
  };

  return {
    suggest: (query: SlotQuery): SlotSuggestion[] => {
      ctx.invalid(validateSlotQuery(query, ctx.texts.fields));
      const stretch = ctx.stretchOf(query.from, query.to);
      const inService = listResources({
        status: "in_service",
        ...(query.branch === undefined ? {} : { branch: query.branch }),
      });
      const used = new Map<string, Resource>();
      const steps = query.steps.map((step) => ({
        minutes: step.minutes,
        holdsCustomer: step.holdsCustomer ?? true,
        needs: step.needs.map((need) => {
          const candidates = fitting(need, inService);
          for (const resource of candidates) used.set(resource.id, resource);
          return {
            candidates: candidates.map((resource) => resource.id),
            quantity: need.quantity ?? 1,
            prepMin: need.prepMin ?? 0,
            ...(need.as === undefined ? {} : { as: need.as }),
          };
        }),
      }));
      const moved = movedBy(query.group, query.owner);
      const days = new Map<string, TimeRange[]>();
      const record = query.record ?? {};
      const accepts = (
        _step: number,
        at: Stretch,
        uses: readonly ResourceUse[]
      ): boolean =>
        ctx.constrain(
          {
            record: "candidate",
            id: query.owner?.id ?? null,
            kind: record.kind ?? null,
            branch: query.branch ?? null,
            groupType: record.groupType ?? query.group?.type ?? null,
            groupId: record.groupId ?? query.group?.id ?? null,
            capacity: record.capacity ?? null,
          },
          at,
          uses.map((use) => {
            const resource = used.get(use.resourceId) as Resource;
            return { use, resource, capacity: 1 };
          })
        ).length === 0;
      return suggestSlots({
        ...stretch,
        resources: [...used.values()].map((resource) =>
          read(resource, stretch, days, moved)
        ),
        steps,
        ...(query.gridMin === undefined ? {} : { gridMin: query.gridMin }),
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        preferred: query.preferred ?? [],
        resourcePrepMin: query.resourcePrepMin ?? {},
        customerBusy: query.customerBusy ?? [],
        ...(ctx.constraints.size === 0 ? {} : { accepts }),
      });
    },
  };
};

export { createSlots };
