import { searchText } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import {
  earliestFit,
  isWallTime,
  validateCandidateQuery,
  validateResourceInput,
} from "@handijitcom/domain-scheduling";
import type {
  Candidate,
  CandidateQuery,
  FirstFree,
  FirstFreeQuery,
  PlanningConstraint,
  Resource,
  ResourceInput,
  ResourceQuery,
  ResourceResolver,
  SchedulingApi,
} from "@handijitcom/domain-scheduling";

import { sortKeyTr } from "@handijitcom/tr";

import { COUNTABLE, KIND, useOf } from "./context";
import type { Context } from "./context";
import { toAllocation, toResource } from "./rows";

/** Resources: their kinds, their records and the first one to come free. */
const createResources = (ctx: Context): SchedulingApi["resources"] => {
  const list = (query: ResourceQuery = {}): Resource[] => {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (query.kind !== undefined) {
      where.push("kind = ?");
      params.push(query.kind);
    }
    if (query.status !== undefined) {
      where.push("status = ?");
      params.push(query.status);
    }
    if (query.branch !== undefined) {
      where.push("branch IS ?");
      params.push(query.branch);
    }
    if (query.subjectType !== undefined) {
      where.push("subject_type = ?");
      params.push(query.subjectType);
    }
    if (query.subjectId !== undefined) {
      where.push("subject_id = ?");
      params.push(query.subjectId);
    }
    if (query.search !== undefined && query.search.trim() !== "") {
      where.push("search LIKE ?");
      params.push(`%${searchText(query.search)}%`);
    }
    const skills = query.skills ?? [];
    return ctx.stores.resource
      .list({
        ...(where.length === 0 ? {} : { where: where.join(" AND "), params }),
        orderBy: "sort_order, name_sort, id",
      })
      .map(toResource)
      .filter((resource) =>
        skills.every((skill) => resource.skills.includes(skill))
      );
  };

  const get = (id: string): Resource =>
    ctx.found(ctx.resourceRow(id), "resource");

  return {
    register: (kind: string, resolver: ResourceResolver): void => {
      if (!KIND.test(kind) || typeof resolver !== "object" || resolver === null)
        throw new TypeError(
          `resources.register: expected a kind like "lift" and a resolver object, received ${JSON.stringify(kind)}`
        );
      ctx.resolvers.set(kind, resolver);
    },

    save: (input: ResourceInput): Resource => {
      ctx.invalid(validateResourceInput(input, ctx.texts.fields));
      const resolver = ctx.resolverOf(input.kind);
      const subjectType = input.subjectType ?? null;
      const subjectId = input.subjectId ?? null;
      if (subjectType !== null && subjectId !== null) {
        const types = resolver.subjectTypes ?? [];
        if (types.length > 0 && !types.includes(subjectType))
          ctx.invalid({ subjectType: ctx.texts.fields.invalid });
        if (resolver.resolve?.(subjectType, subjectId) === null)
          ctx.fail("subjectNotFound");
      }
      const calendarId = input.calendarId ?? null;
      if (calendarId !== null)
        ctx.found(ctx.calendarRow(calendarId), "calendar");
      const name = input.name.trim();
      const values = {
        kind: input.kind,
        name,
        name_sort: sortKeyTr(name),
        code: input.code?.trim() || null,
        subject_type: subjectType,
        subject_id: subjectId,
        skills: [...new Set((input.skills ?? []).map((skill) => skill.trim()))],
        status: input.status ?? "in_service",
        branch: input.branch ?? null,
        region: input.region ?? null,
        calendar_id: calendarId,
        daily_capacity_min: input.dailyCapacityMin ?? null,
        attributes: input.attributes ?? {},
        sort_order: input.sortOrder ?? 0,
        note: input.note ?? null,
      };
      return ctx.tx(() =>
        toResource(
          input.id === undefined
            ? ctx.stores.resource.insert(values)
            : ctx.stores.resource.update(
                input.id,
                ctx.versionOf(input.version),
                values
              )
        )
      );
    },

    get,
    list,

    remove: (id: string, version: number): Resource =>
      ctx.tx(() => {
        get(id);
        return toResource(ctx.stores.resource.remove(id, version));
      }),

    /**
     * Resources by when they come free from `at` (the end of what holds them, a plan entry's
     * planned end), earliest first: free now, then the first to end; at one time in the list's
     * order. The status filter (default: in service) leaves a broken lift out.
     */
    firstFree: (query: FirstFreeQuery): FirstFree[] => {
      if (!isWallTime(query.at)) ctx.invalid({ at: ctx.texts.fields.wallTime });
      const durationMin = query.durationMin ?? 1;
      const quantity = query.quantity ?? 1;
      const keep =
        query.filter ??
        ctx.options.statusFilter ??
        ((resource: Resource) => resource.status === "in_service");
      const found: FirstFree[] = [];
      for (const resource of list({
        ...(query.kind === undefined ? {} : { kind: query.kind }),
        ...(query.branch === undefined ? {} : { branch: query.branch }),
        ...(query.skills === undefined ? {} : { skills: query.skills }),
      }).filter(keep)) {
        const holdings = ctx
          .all(
            "SELECT * FROM scheduling_allocation WHERE resource_id = ? AND starts_at >= ? AND ends_at > ? ORDER BY starts_at",
            resource.id,
            ctx.heldSince(query.at),
            query.at
          )
          .map(toAllocation);
        const freeAt = earliestFit(
          holdings,
          ctx.capacityOf(resource),
          quantity,
          query.at,
          durationMin
        );
        if (freeAt !== null)
          found.push({
            resource,
            freeAt,
            busyUntil: freeAt > query.at ? freeAt : null,
          });
      }
      // A stable sort: at one time the resources keep the list's order.
      return found.toSorted((a, b) =>
        a.freeAt < b.freeAt ? -1 : a.freeAt > b.freeAt ? 1 : 0
      );
    },

    registerConstraint: (
      name: string,
      constraint: PlanningConstraint
    ): void => {
      if (!KIND.test(name) || typeof constraint !== "function")
        throw new TypeError(
          `resources.registerConstraint: expected a name like "room_gear" and a function, received ${JSON.stringify(name)}`
        );
      ctx.constraints.set(name, constraint);
    },

    /**
     * The resources that can take a stretch (a substitute teacher, another mechanic for a day's
     * jobs): each checked as a record on it would be, with the sector constraints as the
     * candidate list's filter. Those that fit come first, each group in the list's order.
     */
    candidates: (query: CandidateQuery): Candidate[] => {
      ctx.invalid(validateCandidateQuery(query, ctx.texts.fields));
      const wanted =
        query.resourceIds === undefined
          ? null
          : new Set<string>(query.resourceIds);
      const region = query.region;
      const stretch = { startsAt: query.startsAt, endsAt: query.endsAt };
      const record = query.record ?? {};
      return list({
        ...(query.kind === undefined ? {} : { kind: query.kind }),
        ...(query.branch === undefined ? {} : { branch: query.branch }),
        ...(query.skills === undefined ? {} : { skills: query.skills }),
      })
        .filter(
          (resource) =>
            (wanted === null || wanted.has(resource.id)) &&
            (region === undefined ||
              resource.region === null ||
              resource.region === region)
        )
        .map((resource): Candidate => {
          const capacity = ctx.capacityOf(resource);
          const quantity =
            resource.kind === COUNTABLE || capacity > 1
              ? (query.quantity ?? 1)
              : 1;
          const conflicts = ctx.check({
            ownerType: query.owner?.type ?? "",
            ownerId: query.owner?.id ?? null,
            stretch,
            held: [
              {
                use: useOf(resource.id, quantity, query.prepMin),
                resource,
                capacity,
              },
            ],
            subject: {
              record: "candidate",
              id: query.owner?.id ?? null,
              kind: record.kind ?? null,
              branch: query.branch ?? null,
              groupType: record.groupType ?? null,
              groupId: record.groupId ?? null,
              capacity: record.capacity ?? null,
            },
          });
          return { resource, fits: conflicts.length === 0, conflicts };
        })
        .filter((candidate) => query.all === true || candidate.fits)
        .toSorted((a, b) => Number(b.fits) - Number(a.fits));
    },
  };
};

export { createResources };
