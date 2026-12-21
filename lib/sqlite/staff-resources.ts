import {
  mergeSchedulingTexts,
  SCHEDULING_RECORD_TYPES,
  schedulingError,
} from "@handijitcom/domain-scheduling";
import type {
  Availability,
  Resource,
  ResourceId,
  ResourceInput,
  SchedulingApi,
  SchedulingTextOverrides,
} from "@handijitcom/domain-scheduling";

import type { SchedulingHost } from "./context";

/** Options of `staffResources`. */
type StaffResourcesOptions = {
  /** What a person is in the engine (`employee.staff`): the `subjectType` of their resource. */
  subjectType: string;
  /** The kind of their resource; default `person`. */
  kind?: string;
  /** The program's words over `SCHEDULING_TEXTS` (`errors.noResource`). */
  texts?: SchedulingTextOverrides;
};
/** Working hours on a weekday, 1 Monday … 7 Sunday; two rows a day leave a break between them. */
type StaffHours = { weekday: number; start: string; end: string };
/** A person's place in the plan: a resource's fields, and whose it is. */
type StaffResourceInput = Omit<
  ResourceInput,
  "kind" | "subjectType" | "subjectId"
> & { personId: string };
/** A person who does not come, for days or for the same hours of each. */
type AbsenceInput = {
  personId: string;
  from: string;
  to: string;
  start?: string | null;
  end?: string | null;
  note?: string | null;
};
/** Work planned on a person who does not come. */
type AffectedRecord = {
  /** The engine's record for a plan entry; the appointment or session itself otherwise. */
  type: string;
  id: string;
  /** The group of a plan entry (the appointment whose step it is), or null. */
  group: { type: string; id: string } | null;
  title: string | null;
  startsAt: string;
  endsAt: string;
};
/** What an absence met. */
type AbsenceResult = { resourceId: ResourceId; affected: AffectedRecord[] };

/** People as resources of the plan. */
type StaffResources = {
  /** A person's resource, or null when they are not in the plan. */
  find: (personId: string) => Resource | null;
  /** A person's resource; `NOT_FOUND` (`noResource`) when they are not in the plan. */
  ofPerson: (personId: string) => Resource;
  /**
   * Puts a person in the plan, or changes their resource: a field left out keeps its value. A
   * `version` given is checked; without one the resource is changed as it stands.
   */
  save: (input: StaffResourceInput) => Resource;
  /** A person's weekly working hours. */
  hours: (personId: string) => StaffHours[];
  /** Replaces a person's weekly working hours whole; their days away stay. */
  saveHours: (personId: string, hours: readonly StaffHours[]) => StaffHours[];
  /** Marks a person away and names the work planned on them then, to plan again. */
  markAbsent: (input: AbsenceInput) => AbsenceResult;
};

const PLAN = SCHEDULING_RECORD_TYPES.plan;

/**
 * An engine's people as resources of the plan: one resource a person, their weekly hours and
 * their days away. The person is the engine's record, known here by its type and id alone.
 * `host` is the context the service was made with; each write runs in one transaction.
 */
const staffResources = (
  host: SchedulingHost,
  scheduling: Pick<SchedulingApi, "resources" | "availability" | "plan">,
  { subjectType, kind = "person", texts }: StaffResourcesOptions
): StaffResources => {
  const data = "data" in host ? host.data : host;
  const { resources, availability, plan } = scheduling;
  const words = mergeSchedulingTexts(texts);

  const find = (personId: string): Resource | null =>
    resources.list({ kind, subjectType, subjectId: personId })[0] ?? null;
  const ofPerson = (personId: string): Resource => {
    const resource = find(personId);
    if (resource === null)
      throw schedulingError(
        words,
        "noResource",
        {},
        { personId: words.errors.noResource }
      );
    return resource;
  };
  /** The weekly open rows: the working hours, not a day away. */
  const weekly = (resourceId: string): Availability[] =>
    availability
      .list({ resourceId })
      .filter((row) => row.weekday !== null && row.available);
  const hours = (personId: string): StaffHours[] =>
    weekly(ofPerson(personId).id).map((row) => ({
      weekday: row.weekday as number,
      start: row.start as string,
      end: row.end as string,
    }));

  return {
    find,
    ofPerson,
    save: ({ personId, ...input }) =>
      data.transaction(() => {
        const own = { kind, subjectType, subjectId: personId };
        const previous =
          input.id === undefined ? find(personId) : resources.get(input.id);
        return resources.save(
          previous === null
            ? { ...input, ...own }
            : {
                ...previous,
                // Named by its id, a change must say which version it saw.
                ...(input.id === undefined ? {} : { version: undefined }),
                ...input,
                ...own,
              }
        );
      }),
    hours,
    saveHours: (personId, rows) =>
      data.transaction(() => {
        const { id } = ofPerson(personId);
        for (const row of weekly(id)) availability.remove(row.id, row.version);
        for (const { weekday, start, end } of rows)
          availability.save({ resourceId: id, weekday, start, end });
        return hours(personId);
      }),
    markAbsent: ({ personId, ...away }) =>
      data.transaction(() => {
        const { id } = ofPerson(personId);
        const { affected } = availability.markAway({ resourceId: id, ...away });
        return {
          resourceId: id,
          affected: affected.map(
            ({ ownerType, ownerId, title, startsAt, endsAt }) => {
              // A plan entry's holding names the record it plans.
              const entry = ownerType === PLAN ? plan.get(ownerId) : null;
              return {
                type: entry?.ownerType ?? ownerType,
                id: entry?.ownerId ?? ownerId,
                group:
                  typeof entry?.groupType === "string"
                    ? { type: entry.groupType, id: entry.groupId as string }
                    : null,
                title,
                startsAt,
                endsAt,
              };
            }
          ),
        };
      }),
  };
};

export type {
  AbsenceInput,
  AbsenceResult,
  AffectedRecord,
  StaffHours,
  StaffResourceInput,
  StaffResources,
  StaffResourcesOptions,
};
export default staffResources;
