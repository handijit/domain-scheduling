import { describe, expect, test } from "vitest";

import {
  validateAppointmentInput,
  validatePlanInput,
  validateRange,
  validateResourceInput,
  validateSeriesInput,
  validateSessionInput,
  validateStatusRuleInput,
} from "../../lib/index";

const fields = (errors: Partial<Record<string, string>>) => Object.keys(errors);

describe("validation", () => {
  test("a resource", () => {
    expect(validateResourceInput({ kind: "lift", name: "Lift" })).toEqual({});
    expect(
      fields(
        validateResourceInput({
          kind: "lift",
          name: 5 as never,
          code: "x".repeat(51),
          subjectType: "asset.object",
          skills: ["ok", " "],
          status: "lost" as never,
          dailyCapacityMin: 0,
          attributes: [] as never,
          sortOrder: 1.5,
          note: "n",
        })
      )
    ).toEqual([
      "name",
      "code",
      "subjectId",
      "skills",
      "status",
      "dailyCapacityMin",
      "attributes",
      "sortOrder",
    ]);
    expect(
      fields(
        validateResourceInput({
          kind: "lift",
          name: "L",
          skills: "x" as never,
          attributes: null as never,
        })
      )
    ).toEqual(["skills", "attributes"]);
    expect(
      fields(
        validateResourceInput({
          kind: "lift",
          name: "L",
          skills: Array.from({ length: 51 }, () => "a"),
          attributes: 1 as never,
        })
      )
    ).toEqual(["skills", "attributes"]);
  });

  test("an appointment, a plan entry and a session", () => {
    const stretch = {
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
      resources: [{ resourceId: "r" }],
    };
    expect(validateAppointmentInput(stretch)).toEqual({});
    expect(
      fields(
        validateAppointmentInput({
          ...stretch,
          endsAt: "2026-11-24T10:00",
          subjectId: "v",
        })
      )
    ).toEqual(["endsAt", "subjectId"]);
    expect(
      fields(
        validateAppointmentInput({
          ...stretch,
          resources: [{ resourceId: "r" }, { resourceId: "r" }],
        })
      )
    ).toEqual(["resources"]);
    expect(
      fields(validateAppointmentInput({ ...stretch, resources: "x" as never }))
    ).toEqual(["resources"]);
    expect(
      fields(
        validateAppointmentInput({
          ...stretch,
          resources: [{ resourceId: "r", quantity: 0 }],
        })
      )
    ).toEqual(["resources"]);
    expect(
      validatePlanInput({ ...stretch, ownerType: "t", ownerId: "i" })
    ).toEqual({});
    expect(
      fields(
        validateSessionInput({
          kind: "lesson",
          startsAt: "2026-11-16T10:00",
          durationMin: 60,
          groupId: "g",
          capacity: -1,
          cancelWindowMin: -1,
          resources: [{ resourceId: "r" }],
        })
      )
    ).toEqual(["groupId", "capacity", "cancelWindowMin"]);
    expect(
      fields(
        validateSessionInput({
          kind: "lesson",
          startsAt: "2026-11-16T10:00",
          resources: [{ resourceId: "r" }],
        } as never)
      )
    ).toEqual(["durationMin"]);
  });

  test("a series, a status rule and a stretch", () => {
    const series = {
      kind: "lesson",
      durationMin: 60,
      resources: [{ resourceId: "r" }],
    };
    expect(
      validateSeriesInput({
        ...series,
        rule: {
          schema: 1,
          frequency: "daily",
          start: "2026-11-16",
          time: "10:00",
        },
        until: "2026-11-20",
      })
    ).toEqual({});
    expect(
      fields(
        validateSeriesInput({
          ...series,
          rule: {
            schema: 1,
            frequency: "daily",
            start: "2026-11-16",
            time: "10:00",
          },
          until: "x",
        })
      )
    ).toEqual(["until"]);
    expect(
      validateStatusRuleInput({
        status: "present",
        deducts: true,
        notifyDelayMin: 5,
      })
    ).toEqual({});
    expect(
      fields(
        validateStatusRuleInput({
          status: "present",
          deducts: "yes" as never,
          notifyDelayMin: -1,
        })
      )
    ).toEqual(["deducts", "notifyDelayMin"]);
    expect(validateRange("2026-11-16T00:00", "2026-11-17T00:00")).toEqual({});
  });
});
