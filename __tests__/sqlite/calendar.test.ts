import { describe, expect, test } from "vitest";

import { refusal, setup, WEEK } from "../support/scheduling";

// Working calendars with the public holidays, and resources' availability (course brief S2: the
// teachers' and the classrooms' open hours are this module's).

describe("working calendars", () => {
  test("hours, public holidays, an eve from 13:00, an exception and a branch's own calendar", () => {
    const { service } = setup();
    const company = service.calendar.save({
      name: "Firma",
      hours: { ...WEEK, "7": [] },
      note: "Pazar kapalı",
    });
    expect(company).toMatchObject({
      branch: null,
      observeHolidays: true,
      halfDays: "holiday",
    });
    expect(Object.keys(company.hours)).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(
      refusal(() => service.calendar.save({ name: "İkinci", hours: WEEK })).code
    ).toBe("INVALID");

    // 28 Ekim 2026 (Wednesday) is the eve of 29 Ekim (Thursday).
    const days = service.calendar.days({
      from: "2026-10-28",
      to: "2026-11-01",
    });
    expect(
      days.map((d) => [d.date, d.hours, d.holidays.map((h) => h.halfDay)])
    ).toEqual([
      ["2026-10-28", [{ start: "09:00", end: "13:00" }], [true]],
      ["2026-10-29", [], [false]],
      ["2026-10-30", [{ start: "09:00", end: "18:00" }], []],
      ["2026-10-31", [{ start: "09:00", end: "13:00" }], []],
      ["2026-11-01", [], []],
    ]);

    // An exception opens the holiday morning.
    const exception = service.calendar.saveException({
      calendarId: company.id,
      date: "2026-10-29",
      hours: [{ start: "10:00", end: "12:00" }],
      name: "Sayım",
    });
    expect(
      service.calendar.days({ from: "2026-10-29", to: "2026-10-29" })[0]
    ).toMatchObject({
      hours: [{ start: "10:00", end: "12:00" }],
      holidays: [],
      exception: "Sayım",
      calendarId: company.id,
    });
    // Saving the day again changes the same exception; an empty day closes it.
    const again = service.calendar.saveException({
      calendarId: company.id,
      date: "2026-10-29",
      hours: [],
    });
    expect(again).toMatchObject({
      id: exception.id,
      version: 2,
      hours: [],
      name: null,
    });
    expect(service.calendar.exceptions(company.id)).toHaveLength(1);
    service.calendar.removeException(again.id, again.version);
    expect(service.calendar.exceptions(company.id)).toEqual([]);
    expect(
      refusal(() => service.calendar.removeException(again.id, 3)).message
    ).toBe("Takvim günü bulunamadı.");

    const kadikoy = service.calendar.save({
      name: "Kadıköy",
      branch: "kadikoy",
      hours: { "1": [{ start: "08:00", end: "00:00" }] },
      observeHolidays: false,
      halfDays: "workday",
    });
    expect(
      service.calendar.days({
        from: "2026-11-16",
        to: "2026-11-16",
        branch: "kadikoy",
      })[0]?.hours
    ).toEqual([{ start: "08:00", end: "00:00" }]);
    expect(
      service.calendar.days({
        from: "2026-11-16",
        to: "2026-11-16",
        branch: "atasehir",
      })[0]?.calendarId
    ).toBe(company.id);
    expect(
      service.calendar.days({
        from: "2026-11-16",
        to: "2026-11-16",
        calendarId: kadikoy.id,
      })[0]?.calendarId
    ).toBe(kadikoy.id);
    expect(service.calendar.list().map((c) => c.name)).toEqual([
      "Firma",
      "Kadıköy",
    ]);
    const renamed = service.calendar.save({
      ...kadikoy,
      id: kadikoy.id,
      version: kadikoy.version,
      name: "Kadıköy şube",
    });
    expect(renamed.name).toBe("Kadıköy şube");
    service.calendar.remove(kadikoy.id, renamed.version);
    expect(refusal(() => service.calendar.get(kadikoy.id)).message).toBe(
      "Çalışma takvimi bulunamadı."
    );
    expect(
      refusal(() =>
        service.calendar.save({ name: "", hours: { "8": [] } as never })
      ).fields.map((f) => f.field)
    ).toEqual(["name", "hours"]);
    expect(
      refusal(() =>
        service.calendar.save({
          name: "X",
          hours: [] as never,
          halfDays: "x" as never,
          observeHolidays: 1 as never,
        })
      ).fields.map((f) => f.field)
    ).toEqual(["hours", "observeHolidays", "halfDays"]);
    expect(
      refusal(() =>
        service.calendar.save({
          name: "X",
          branch: "b",
          hours: { "1": [{ start: "18:00", end: "09:00" }] },
        })
      ).fields
    ).toEqual([
      { field: "hours", message: "Bitiş başlangıçtan sonra olmalı." },
    ]);
    expect(
      refusal(() =>
        service.calendar.save({
          name: "X",
          branch: "b",
          hours: { "1": "x" as never },
        })
      ).code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        service.calendar.saveException({
          calendarId: "",
          date: "x",
          hours: [{ start: "9", end: "10:00" }],
        })
      ).fields.map((f) => f.field)
    ).toEqual(["calendarId", "date", "hours"]);
  });

  test("no calendar: open all day; a holiday outside the calendar's years is refused in Turkish", () => {
    const { service } = setup();
    expect(
      service.calendar.days({ from: "2026-10-29", to: "2026-10-29" })[0]
    ).toMatchObject({
      hours: [{ start: "00:00", end: "00:00" }],
      calendarId: null,
    });
    service.calendar.save({ name: "Firma", hours: WEEK });
    expect(
      refusal(() =>
        service.calendar.days({ from: "2036-01-01", to: "2036-01-01" })
      ).message
    ).toBe(
      "01.01.2036 için resmî tatil takvimi yok; tarih 19.03.1981 ile 31.12.2035 arasında olmalı."
    );
    expect(
      refusal(() =>
        service.calendar.days({ from: "2026-01-01", to: "2027-06-01" })
      ).fields
    ).toEqual([{ field: "to", message: "Aralık en çok 400 gün olabilir." }]);
    expect(
      refusal(() => service.calendar.days({ from: "x", to: "y" })).fields.map(
        (f) => f.field
      )
    ).toEqual(["from", "to"]);
    expect(
      refusal(() =>
        service.calendar.days({ from: "2026-01-02", to: "2026-01-01" })
      ).fields[0]?.field
    ).toBe("to");
  });

  test("a resource's own calendar, the injected holiday calendar and the company's time zone", () => {
    const { data } = setup();
    void data;
    const s = setup({
      holidays: {
        holidaysOn: (date) =>
          date === "2026-11-18"
            ? [{ name: "Şirket günü", halfDay: false }]
            : [],
        coverage: { from: "2026-01-01", to: "2026-12-31" },
      },
      timeZone: "Europe/Istanbul",
    });
    const own = s.service.calendar.save({
      name: "Gece",
      branch: "gece",
      hours: { "3": [{ start: "20:00", end: "00:00" }] },
    });
    const guard = s.resource("Bekçi", "person", { calendarId: own.id });
    expect(
      s.service.availability
        .openHours({ resourceId: guard, from: "2026-11-11", to: "2026-11-18" })
        .map((d) => d.hours)
    ).toEqual([[{ start: "20:00", end: "00:00" }], [], [], [], [], [], [], []]);
  });
});

describe("availability", () => {
  test("weekly hours, a day away, a dated extra and the free time left by bookings", () => {
    const { service, resource } = setup();
    service.calendar.save({ name: "Firma", hours: WEEK });
    const teacher = resource("Öğretmen", "person");
    const monday = service.availability.save({
      resourceId: teacher,
      weekday: 1,
      start: "09:00",
      end: "12:00",
    });
    service.availability.save({
      resourceId: teacher,
      weekday: 2,
      start: "14:00",
      end: "18:00",
      validFrom: "2026-11-01",
      validTo: "2026-12-31",
    });
    const away = service.availability.save({
      resourceId: teacher,
      date: "2026-11-23",
      available: false,
      note: "İzin",
    });
    service.availability.save({
      resourceId: teacher,
      date: "2026-11-24",
      available: false,
      start: "14:00",
      end: "15:00",
    });
    service.availability.save({
      resourceId: teacher,
      date: "2026-11-25",
      start: "10:00",
      end: "11:00",
    });
    expect(monday).toMatchObject({
      weekday: 1,
      date: null,
      available: true,
      start: "09:00",
      end: "12:00",
    });
    expect(away).toMatchObject({
      weekday: null,
      start: null,
      available: false,
    });
    expect(
      service.availability.openHours({
        resourceId: teacher,
        from: "2026-11-23",
        to: "2026-11-26",
      })
    ).toEqual([
      { date: "2026-11-23", hours: [] },
      { date: "2026-11-24", hours: [{ start: "15:00", end: "18:00" }] },
      { date: "2026-11-25", hours: [{ start: "10:00", end: "11:00" }] },
      { date: "2026-11-26", hours: [] },
    ]);
    expect(service.availability.list({ resourceId: teacher })).toHaveLength(5);
    expect(
      service.availability.list({
        resourceId: teacher,
        from: "2026-11-24",
        to: "2026-11-24",
      })
    ).toHaveLength(3);
    expect(
      service.availability.list({ resourceId: teacher, from: "2027-01-01" })
    ).toHaveLength(1);
    expect(
      service.availability.list({ resourceId: teacher, to: "2026-10-01" })
    ).toHaveLength(1);
    expect(
      refusal(() =>
        service.availability.list({ resourceId: teacher, from: "x" })
      ).code
    ).toBe("INVALID");

    // A lesson outside the teacher's hours is a conflict.
    const outside = refusal(() =>
      service.sessions.save({
        kind: "private",
        startsAt: "2026-11-16T11:30",
        durationMin: 60,
        resources: [{ resourceId: teacher }],
      })
    );
    expect(outside.message).toBe(
      "Öğretmen Pazartesi 12:00–12:30 (16.11.2026) uygun değil."
    );
    service.sessions.save({
      kind: "private",
      startsAt: "2026-11-16T10:00",
      durationMin: 60,
      resources: [{ resourceId: teacher }],
    });
    expect(
      service.availability.freeTimes({
        resourceIds: [teacher],
        from: "2026-11-16",
        to: "2026-11-16",
      })
    ).toEqual([
      {
        resourceId: teacher,
        startsAt: "2026-11-16T09:00",
        endsAt: "2026-11-16T10:00",
      },
      {
        resourceId: teacher,
        startsAt: "2026-11-16T11:00",
        endsAt: "2026-11-16T12:00",
      },
    ]);
    expect(
      service.availability.freeTimes({
        resourceIds: [teacher],
        from: "2026-11-16T09:30",
        to: "2026-11-16T11:30",
        minMinutes: 31,
      })
    ).toEqual([]);

    const changed = service.availability.save({
      ...monday,
      id: monday.id,
      version: monday.version,
      resourceId: teacher,
      end: "13:00",
    });
    expect(changed.end).toBe("13:00");
    service.availability.remove(changed.id, changed.version);
    expect(
      refusal(() => service.availability.remove(changed.id, 3)).message
    ).toBe("Uygunluk kaydı bulunamadı.");
    expect(
      refusal(() => service.availability.list({ resourceId: "none" })).message
    ).toBe("Kaynak bulunamadı.");
  });

  test("bad rows are refused field by field", () => {
    const { service, resource } = setup();
    const r = resource("R", "person");
    const fields = (input: Parameters<typeof service.availability.save>[0]) =>
      refusal(() => service.availability.save(input)).fields.map(
        (f) => f.field
      );
    expect(
      fields({
        resourceId: "",
        weekday: 1,
        date: "2026-11-16",
        start: "09:00",
        end: "10:00",
      })
    ).toEqual(["resourceId", "weekday"]);
    expect(
      fields({ resourceId: r, weekday: 8, start: "09:00", end: "10:00" })
    ).toEqual(["weekday"]);
    expect(fields({ resourceId: r, weekday: 1, available: false })).toEqual([
      "available",
    ]);
    expect(
      fields({ resourceId: r, weekday: 1, start: "10:00", end: "09:00" })
    ).toEqual(["start"]);
    expect(
      fields({
        resourceId: r,
        date: "2026-11-16",
        start: "09:00",
        end: "10:00",
        validFrom: "2026-11-01",
      })
    ).toEqual(["validFrom"]);
    expect(
      fields({
        resourceId: r,
        weekday: 1,
        start: "09:00",
        end: "10:00",
        validFrom: "2026-12-01",
        validTo: "2026-11-01",
      })
    ).toEqual(["validTo"]);
    expect(
      fields({ resourceId: r, date: "2026-11-16", available: "no" as never })
    ).toEqual(["available", "start"]);
  });

  test("a countable resource's free time is where its units run out", () => {
    const { service, counts, resource } = setup();
    counts.set("lanes", 2);
    const lanes = resource("Kulvar", "countable", {
      subjectType: "asset.countable",
      subjectId: "lanes",
    });
    for (const startsAt of [
      "2026-11-16T10:00",
      "2026-11-16T10:30",
      "2026-11-16T11:00",
    ])
      service.sessions.save({
        kind: "reservation",
        startsAt,
        durationMin: 60,
        resources: [{ resourceId: lanes }],
      });
    expect(
      service.availability.freeTimes({
        resourceIds: [lanes],
        from: "2026-11-16T09:00",
        to: "2026-11-16T13:00",
      })
    ).toEqual([
      {
        resourceId: lanes,
        startsAt: "2026-11-16T09:00",
        endsAt: "2026-11-16T10:30",
      },
      {
        resourceId: lanes,
        startsAt: "2026-11-16T11:30",
        endsAt: "2026-11-16T13:00",
      },
    ]);
  });
});
