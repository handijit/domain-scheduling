import { describe, expect, test } from "vitest";

import {
  addMinutes,
  availabilityOn,
  calendarDay,
  cancelledOnTime,
  commonHours,
  daysOf,
  earliestFit,
  endOf,
  freeOn,
  instantOfWall,
  isWallTime,
  minutesBetween,
  minutesIn,
  offerExpiry,
  overlaps,
  peakUsage,
  saturated,
  startOf,
  uncovered,
  wallOfInstant,
} from "../../lib/index";
import { intersect, subtract, union } from "../../lib/helpers/span.helper";

describe("wall-clock time", () => {
  test("reads, adds and compares wall times without a time zone", () => {
    expect(isWallTime("2026-11-16T10:00")).toBe(true);
    for (const bad of [
      "2026-02-30T10:00",
      "2026-11-16 10:00",
      "2026-11-16T24:00",
      5,
      "2026-11-16T10:00:00",
    ])
      expect(isWallTime(bad)).toBe(false);
    expect(addMinutes("2026-11-16T23:30", 45)).toBe("2026-11-17T00:15");
    expect(addMinutes("2026-11-16T00:15", -30)).toBe("2026-11-15T23:45");
    expect(addMinutes("2026-11-16T10:00", 0)).toBe("2026-11-16T10:00");
    expect(minutesBetween("2026-11-16T23:30", "2026-11-17T00:15")).toBe(45);
    expect(
      overlaps({ startsAt: "a", endsAt: "c" }, { startsAt: "b", endsAt: "d" })
    ).toBe(true);
    expect(
      overlaps({ startsAt: "a", endsAt: "b" }, { startsAt: "b", endsAt: "c" })
    ).toBe(false);
    expect(daysOf("2026-11-16T22:00", "2026-11-18T00:00")).toEqual([
      "2026-11-16",
      "2026-11-17",
    ]);
    expect(daysOf("2026-11-16T22:00", "2026-11-17T01:00")).toEqual([
      "2026-11-16",
      "2026-11-17",
    ]);
    expect(startOf("2026-11-16")).toBe("2026-11-16T00:00");
    expect(startOf("2026-11-16T08:00")).toBe("2026-11-16T08:00");
    expect(startOf("x")).toBeNull();
    expect(endOf("2026-11-16")).toBe("2026-11-17T00:00");
    expect(endOf("2026-11-16T08:00")).toBe("2026-11-16T08:00");
    expect(endOf(undefined)).toBeNull();
    expect(
      new Date(
        instantOfWall("2026-11-16T10:00", "Europe/Istanbul")
      ).toISOString()
    ).toBe("2026-11-16T07:00:00.000Z");
    expect(
      wallOfInstant(Date.parse("2026-11-16T21:30:00Z"), "Europe/Istanbul")
    ).toBe("2026-11-17T00:30");
  });
});

describe("hours of a day", () => {
  const calendar = {
    id: "c",
    hours: {
      "1": [
        { start: "13:00", end: "18:00" },
        { start: "09:00", end: "13:00" },
      ],
      "3": [{ start: "09:00", end: "18:00" }],
    },
    observeHolidays: true,
    halfDays: "holiday" as const,
  };
  test("weekday hours joined, a full holiday closes, an eve closes from 13:00 unless it is a workday", () => {
    expect(
      calendarDay({
        date: "2026-11-16",
        calendar,
        exception: null,
        holidays: [],
      }).hours
    ).toEqual([{ start: "09:00", end: "18:00" }]);
    expect(
      calendarDay({
        date: "2026-11-17",
        calendar,
        exception: null,
        holidays: [],
      }).hours
    ).toEqual([]);
    expect(
      calendarDay({
        date: "2026-10-28",
        calendar,
        exception: null,
        holidays: [{ name: "Arife", halfDay: true }],
      }).hours
    ).toEqual([{ start: "09:00", end: "13:00" }]);
    expect(
      calendarDay({
        date: "2026-10-28",
        calendar: { ...calendar, halfDays: "workday" },
        exception: null,
        holidays: [{ name: "Arife", halfDay: true }],
      }).hours
    ).toEqual([{ start: "09:00", end: "18:00" }]);
    expect(
      calendarDay({
        date: "2026-10-28",
        calendar: { ...calendar, observeHolidays: false },
        exception: null,
        holidays: [{ name: "x", halfDay: false }],
      }).hours
    ).toEqual([{ start: "09:00", end: "18:00" }]);
    expect(
      calendarDay({
        date: "2026-10-28",
        calendar,
        exception: { hours: [], name: null },
        holidays: [],
      })
    ).toMatchObject({
      hours: [],
      exception: "",
    });
    expect(
      calendarDay({
        date: "2026-10-28",
        calendar: null,
        exception: null,
        holidays: [],
      }).hours
    ).toEqual([{ start: "00:00", end: "00:00" }]);
  });

  test("availability: weekly rows in force, dated rows, rows taken away", () => {
    const row = {
      weekday: null,
      date: null,
      start: null,
      end: null,
      available: true,
      validFrom: null,
      validTo: null,
    };
    expect(availabilityOn([], "2026-11-16")).toEqual([
      { start: "00:00", end: "00:00" },
    ]);
    expect(
      availabilityOn(
        [{ ...row, date: "2026-11-16", available: false }],
        "2026-11-16"
      )
    ).toEqual([]);
    expect(
      availabilityOn(
        [
          {
            ...row,
            weekday: 1,
            start: "09:00",
            end: "12:00",
            validFrom: "2026-12-01",
          },
          {
            ...row,
            weekday: 1,
            start: "13:00",
            end: "17:00",
            validTo: "2026-11-01",
          },
          { ...row, weekday: 1, start: "08:00", end: "09:00" },
        ],
        "2026-11-16"
      )
    ).toEqual([{ start: "08:00", end: "09:00" }]);
  });

  test("the spans' arithmetic", () => {
    expect(
      union([
        [60, 120],
        [100, 200],
        [300, 300],
      ])
    ).toEqual([[60, 200]]);
    expect(intersect([[0, 100]], [[50, 150]])).toEqual([[50, 100]]);
    expect(
      subtract(
        [[0, 100]],
        [
          [20, 30],
          [90, 120],
        ]
      )
    ).toEqual([
      [0, 20],
      [30, 90],
    ]);
    expect(
      commonHours(
        [{ start: "09:00", end: "18:00" }],
        [{ start: "12:00", end: "00:00" }]
      )
    ).toEqual([{ start: "12:00", end: "18:00" }]);
    expect(
      minutesIn([
        { start: "09:00", end: "10:00" },
        { start: "09:30", end: "11:00" },
      ])
    ).toBe(120);
  });

  test("uncovered time and free time", () => {
    const hours = (date: string) =>
      date === "2026-11-16" ? [{ start: "09:00", end: "18:00" }] : [];
    expect(
      uncovered(
        { startsAt: "2026-11-16T10:00", endsAt: "2026-11-16T11:00" },
        hours
      )
    ).toBeNull();
    expect(
      uncovered(
        { startsAt: "2026-11-16T17:00", endsAt: "2026-11-17T01:00" },
        hours
      )
    ).toEqual({
      startsAt: "2026-11-16T18:00",
      endsAt: "2026-11-17T00:00",
    });
    expect(
      uncovered(
        { startsAt: "2026-11-16T08:00", endsAt: "2026-11-16T09:30" },
        hours
      )
    ).toEqual({
      startsAt: "2026-11-16T08:00",
      endsAt: "2026-11-16T09:00",
    });
    expect(
      freeOn(
        "2026-11-16",
        [{ start: "09:00", end: "18:00" }],
        [
          { startsAt: "2026-11-15T20:00", endsAt: "2026-11-16T10:00" },
          { startsAt: "2026-11-16T12:00", endsAt: "2026-11-17T08:00" },
        ]
      )
    ).toEqual([{ startsAt: "2026-11-16T10:00", endsAt: "2026-11-16T12:00" }]);
  });
});

describe("units in use", () => {
  const h = (startsAt: string, endsAt: string, quantity = 1) => ({
    startsAt: `2026-11-16T${startsAt}`,
    endsAt: `2026-11-16T${endsAt}`,
    quantity,
  });
  test("the peak inside a stretch; an end frees units for a start at the same time", () => {
    expect(
      peakUsage(
        [
          h("09:00", "10:00", 2),
          h("10:00", "11:00", 3),
          h("08:00", "09:00", 9),
        ],
        { startsAt: "2026-11-16T09:00", endsAt: "2026-11-16T11:00" }
      )
    ).toBe(3);
    expect(
      peakUsage([h("09:00", "10:30", 2), h("10:00", "11:00", 3)], {
        startsAt: "2026-11-16T09:00",
        endsAt: "2026-11-16T11:00",
      })
    ).toBe(5);
    expect(peakUsage([], { startsAt: "a", endsAt: "b" })).toBe(0);
  });
  test("saturated stretches join where they meet", () => {
    expect(
      saturated(
        [h("09:00", "10:00"), h("10:00", "11:00"), h("12:00", "12:00")],
        1
      )
    ).toEqual([{ startsAt: "2026-11-16T09:00", endsAt: "2026-11-16T11:00" }]);
    expect(saturated([h("09:00", "10:00"), h("09:30", "11:00")], 2)).toEqual([
      { startsAt: "2026-11-16T09:30", endsAt: "2026-11-16T10:00" },
    ]);
    expect(saturated([h("09:00", "10:00")], 2)).toEqual([]);
  });
  test("the earliest fit", () => {
    const busy = [
      h("09:00", "10:00"),
      h("10:00", "11:00"),
      h("11:30", "12:00"),
    ];
    expect(earliestFit(busy, 1, 1, "2026-11-16T09:30", 1)).toBe(
      "2026-11-16T11:00"
    );
    expect(earliestFit(busy, 1, 1, "2026-11-16T09:30", 60)).toBe(
      "2026-11-16T12:00"
    );
    expect(earliestFit(busy, 1, 2, "2026-11-16T09:30", 0)).toBeNull();
  });
});

describe("cancellations and offers", () => {
  test("the window", () => {
    expect(cancelledOnTime("2026-11-16T18:00", "2026-11-16T06:00", 720)).toBe(
      true
    );
    expect(cancelledOnTime("2026-11-16T18:00", "2026-11-16T06:01", 720)).toBe(
      false
    );
    expect(cancelledOnTime("2026-11-16T18:00", "2026-11-16T17:59", null)).toBe(
      true
    );
  });
  test("the offer's timeout", () => {
    const rule = { minutes: 60, shortMinutes: 15, shortWithinMinutes: 180 };
    const now = Date.parse("2026-11-16T07:00:00Z");
    expect(offerExpiry(now, now + 5 * 3600_000, rule)).toBe(now + 3600_000);
    expect(offerExpiry(now, now + 2 * 3600_000, rule)).toBe(now + 15 * 60_000);
    expect(offerExpiry(now, now + 10 * 60_000, rule)).toBe(now + 10 * 60_000);
    expect(offerExpiry(now, now - 1, rule)).toBe(now);
  });
});
