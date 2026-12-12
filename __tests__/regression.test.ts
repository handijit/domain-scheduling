import { describe, expect, test } from "vitest";

import { fillText } from "../lib/index";
import { refusal, setup, WEEK } from "./support/scheduling";

// One test per fixed bug, named after the wrong behaviour; each goes red with its fix reverted.

describe("1.0.0", () => {
  test("fillText filled a mark named after an Object member with that member's source", () => {
    expect(fillText("{constructor} {toString} {count}", { count: 2 })).toBe(
      "{constructor} {toString} 2"
    );
  });

  test("the same mark again moved the participant's version and its mark time", () => {
    const { service, resource } = setup();
    const lesson = service.sessions.save({
      kind: "group",
      startsAt: "2026-11-13T10:00",
      durationMin: 60,
      resources: [{ resourceId: resource("Eğitmen") }],
    });
    const first = service.attendance.mark(lesson.id, "ali", "present", "card");
    const again = service.attendance.mark(lesson.id, "ali", "present", "card");
    expect([again.version, again.markedAt]).toEqual([
      first.version,
      first.markedAt,
    ]);
  });

  test("a write of a record's parts left the record's version as it was", () => {
    const { service, resource } = setup();
    const calendar = service.calendar.save({ name: "Firma", hours: WEEK });
    service.calendar.saveException({
      calendarId: calendar.id,
      date: "2026-11-23",
      hours: [],
    });
    const id = resource("Usta Ali");
    service.availability.save({
      resourceId: id,
      date: "2026-11-23",
      available: false,
    });
    const lesson = service.sessions.save({
      kind: "group",
      startsAt: "2026-11-13T10:00",
      durationMin: 60,
      resources: [{ resourceId: id }],
    });
    service.attendance.enroll(lesson.id, "ali");
    expect([
      service.calendar.get(calendar.id).version,
      service.resources.get(id).version,
      service.sessions.get(lesson.id).version,
    ]).toEqual([2, 2, 2]);
  });

  test("a day outside a holiday port's calendar was refused with tr-codes' dates instead of the port's", () => {
    const { service } = setup({
      holidays: {
        holidaysOn: () => [],
        coverage: { from: "2026-01-01", to: "2026-12-31" },
      },
    });
    const calendar = service.calendar.save({ name: "Firma", hours: WEEK });
    expect(
      refusal(() =>
        service.calendar.days({
          calendarId: calendar.id,
          from: "2027-01-04",
          to: "2027-01-04",
        })
      ).message
    ).toBe(
      "04.01.2027 için resmî tatil takvimi yok; tarih 01.01.2026 ile 31.12.2026 arasında olmalı."
    );
  });

  test("resources listed by the bytes of their names, a Turkish letter after Z", () => {
    const { service, resource } = setup();
    for (const name of ["Zeki", "Çınar", "Ilgaz", "İpek", "Can"])
      resource(name);
    expect(service.resources.list().map((each) => each.name)).toEqual([
      "Can",
      "Çınar",
      "Ilgaz",
      "İpek",
      "Zeki",
    ]);
  });
});
