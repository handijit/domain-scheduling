import { describe, expect, test } from "vitest";

import {
  calendarDay,
  describeConflict,
  validateAwayInput,
  validateCalendarExceptionInput,
  validateCandidateQuery,
} from "../../lib/index";
import type { Conflict } from "../../lib/index";

// The pure side of the wave 1 requests: a calendar day's half day and behavior, the sentence of
// a sector constraint, and the checks a screen runs before it asks (a leave form, the grid, the
// candidates, an appointment's extras).

const calendar = {
  id: "c",
  hours: { "1": [{ start: "09:00", end: "18:00" }] },
  observeHolidays: true,
  halfDays: "holiday" as const,
};

const keys = (fields: object): string[] => Object.keys(fields);

describe("a calendar day with an exception", () => {
  test("hours win; without them: worked, a half day until 13:00, or closed", () => {
    const monday = "2026-11-16";
    const day = (exception: Parameters<typeof calendarDay>[0]["exception"]) =>
      calendarDay({ date: monday, calendar, exception, holidays: [] });
    expect(day({ hours: [], name: null })).toMatchObject({
      hours: [],
      behavior: "shift",
      exception: "",
    });
    expect(day({ hours: [], name: "Arife", halfDay: true }).hours).toEqual([
      { start: "09:00", end: "13:00" },
    ]);
    expect(
      day({ hours: [], name: null, halfDay: true, behavior: "work" }).hours
    ).toEqual([{ start: "09:00", end: "18:00" }]);
    expect(
      day({
        hours: [{ start: "10:00", end: "11:00" }],
        name: null,
        behavior: "skip",
      })
    ).toMatchObject({
      hours: [{ start: "10:00", end: "11:00" }],
      behavior: "skip",
    });
    // On a day the calendar keeps closed, a worked exception without hours stays closed.
    expect(
      calendarDay({
        date: "2026-11-17",
        calendar,
        exception: { hours: [], name: null, behavior: "work" },
        holidays: [],
      }).hours
    ).toEqual([]);
    expect(
      calendarDay({
        date: monday,
        calendar: null,
        exception: null,
        holidays: [],
      }).behavior
    ).toBeNull();
  });
});

describe("a sector constraint's sentence", () => {
  test("names the resource and the constraint's reason", () => {
    const conflict: Conflict = {
      kind: "constraint",
      resourceId: "r" as Conflict["resourceId"],
      resourceName: "Derslik 1",
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
      item: null,
      capacity: null,
      used: null,
      rule: "room_gear",
      reason: "Piyano yok.",
    };
    expect(describeConflict(conflict)).toBe(
      "Derslik 1 bu kayıt için uygun değil: Piyano yok."
    );
    expect(describeConflict({ ...conflict, reason: undefined })).toBe(
      "Derslik 1 bu kayıt için uygun değil: "
    );
  });
});

describe("the checks of the new inputs", () => {
  test("a calendar day's half day and behavior", () => {
    expect(
      validateCalendarExceptionInput({
        calendarId: "c",
        date: "2026-11-16",
        hours: [],
        halfDay: true,
        behavior: "work",
      })
    ).toEqual({});
  });

  test("a leave: the days in order, at most 400, the hours both or none", () => {
    const base = { resourceId: "r", from: "2026-11-16", to: "2026-11-16" };
    expect(validateAwayInput(base)).toEqual({});
    expect(
      validateAwayInput({ ...base, start: "09:00", end: "12:00", note: "İzin" })
    ).toEqual({});
    expect(keys(validateAwayInput({ ...base, end: "12:00" }))).toEqual([
      "start",
    ]);
    expect(
      keys(validateAwayInput({ ...base, start: "12:00", end: "09:00" }))
    ).toEqual(["start"]);
    expect(
      keys(
        validateAwayInput({
          resourceId: "r",
          from: "2026-01-01",
          to: "2027-02-05",
        })
      )
    ).toEqual(["to"]);
    expect(
      validateAwayInput({
        resourceId: "r",
        from: "2026-01-01",
        to: "2027-02-04",
      })
    ).toEqual({});
    expect(
      keys(validateAwayInput({ ...base, note: "x".repeat(2001) }))
    ).toEqual(["note"]);
  });

  test("candidates: a stretch and filters of their own types", () => {
    const base = { startsAt: "2026-11-16T10:00", endsAt: "2026-11-16T11:00" };
    expect(validateCandidateQuery(base)).toEqual({});
    expect(
      validateCandidateQuery({
        ...base,
        kind: "person",
        skills: ["elektrik"],
        branch: null,
        region: "kadikoy",
        resourceIds: ["r"],
        quantity: 2,
        owner: { type: "scheduling.plan", id: "p" },
        record: {
          kind: "group",
          groupType: "membership.group",
          groupId: "g",
          capacity: 0,
        },
        all: true,
      })
    ).toEqual({});
    expect(
      keys(validateCandidateQuery({ ...base, endsAt: "2026-11-23T10:01" }))
    ).toEqual(["endsAt"]);
    expect(
      keys(
        validateCandidateQuery({
          ...base,
          skills: "elektrik" as unknown as string[],
        })
      )
    ).toEqual(["skills"]);
  });
});
