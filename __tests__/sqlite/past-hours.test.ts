import { describe, expect, test } from "vitest";

import { calendarHoursOnSql } from "../../lib/index";
import type { WeekHours } from "../../lib/index";
import { refusal, setup } from "../support/scheduling";

// A change of the working hours never changes a day gone by (12 November 2026 is a Thursday).

const every = (start: string, end: string): WeekHours =>
  Object.fromEntries(
    ["1", "2", "3", "4", "5", "6"].map((day) => [day, [{ start, end }]])
  );

const salon = () => {
  const all = setup();
  const { db, service, setNow } = all;
  const first = service.calendar.save({
    name: "Salon",
    hours: every("09:00", "18:00"),
    observeHolidays: false,
  });
  const change = (hours: WeekHours, more = {}) =>
    service.calendar.save({
      ...service.calendar.get(first.id),
      hours,
      ...more,
    });
  const at = (date: string, time = "12:00") => {
    setNow(`${date}T${time}:00.000+03:00`);
  };
  /** The opening hour of a day, by the service and by the fragment: they never differ. */
  const opens = (date: string): string | undefined => {
    const [day] = service.calendar.days({ from: date, to: date });
    const [row] = db
      .prepare(
        `SELECT ${calendarHoursOnSql("c", "d.date")} AS hours
          FROM (SELECT ? AS date) d JOIN scheduling_calendar c ON c.id = ?`
      )
      .all(date, first.id);
    expect(JSON.parse(row!["hours"] as string)).toEqual(day!.hours);
    return day!.hours[0]?.start;
  };
  const kept = () =>
    db
      .prepare(
        "SELECT valid_to FROM scheduling_calendar_hours ORDER BY valid_to"
      )
      .all()
      .map((row) => row["valid_to"]);
  return { ...all, at, change, first, kept, opens };
};

describe("the hours of a day gone by", () => {
  test("stay those of the day, however often they change after it", () => {
    const { at, change, kept, opens } = salon();
    // The day the calendar was made: its hours are still being written.
    change(every("09:30", "18:00"));
    expect(kept()).toEqual([]);

    at("2026-11-16");
    change(every("10:00", "20:00"));
    // Again on the same day, the last one stands: one day, one change.
    change(every("11:00", "20:00"));
    expect(kept()).toEqual(["2026-11-15"]);
    at("2026-11-18");
    change({});
    expect(kept()).toEqual(["2026-11-15", "2026-11-17"]);

    expect(opens("2026-11-13")).toBe("09:30");
    expect(opens("2026-11-14")).toBe("09:30");
    expect(opens("2026-11-15")).toBeUndefined();
    expect(opens("2026-11-16")).toBe("11:00");
    expect(opens("2026-11-17")).toBe("11:00");
    expect(opens("2026-11-18")).toBeUndefined();
    expect(opens("2026-11-23")).toBeUndefined();
  });

  test("are kept by the company's clock, and only when the hours change", () => {
    const { at, change, first, kept, service } = salon();
    // 00:30 in Istanbul is still the day before in UTC.
    at("2026-11-17", "00:30");
    change(first.hours, { name: "Merkez" });
    expect(kept()).toEqual([]);
    change(every("08:00", "17:00"));
    expect(kept()).toEqual(["2026-11-16"]);
    // A stale save keeps nothing either.
    at("2026-11-20");
    expect(() => change(every("07:00", "17:00"), { version: 1 })).toThrow();
    expect(kept()).toEqual(["2026-11-16"]);
    expect(
      refusal(() =>
        service.calendar.save({
          ...first,
          id: "0193a3c4-7e21-7a3b-9c4d-000000000009",
          forResources: true,
        })
      ).message
    ).toBe("Çalışma takvimi bulunamadı.");
  });

  test("give way to the day's own exception, then as now", () => {
    const { at, change, first, service } = salon();
    service.calendar.saveException({
      calendarId: first.id,
      date: "2026-11-13",
      hours: [{ start: "12:00", end: "15:00" }],
    });
    at("2026-11-16");
    change(every("10:00", "20:00"));
    expect(
      service.calendar
        .days({ from: "2026-11-13", to: "2026-11-14" })
        .map(({ hours }) => hours[0]?.start)
    ).toEqual(["12:00", "09:00"]);
  });
});
