import { describe, expect, test } from "vitest";

import { refusal, setup, WEEK } from "../support/scheduling";

// Wave 1 requests of the service engine: the holiday screen (`planning.holiday`: a half day and
// a behavior: shift, skip, work), loading a year's public holidays
// (`planning.holiday.loadOfficial`), where work that falls on a closed day goes (the contract
// visits' holiday mark) and a technician who could not come (`staff.availability.markAbsent`; the membership engine's `staff.absence.record`).

const calendar = () => {
  const s = setup();
  const company = s.service.calendar.save({ name: "Firma", hours: WEEK });
  return { ...s, company };
};

describe("a calendar's day: a half day and a behavior", () => {
  test("hours set the day; without hours it is worked, open until 13:00 or closed", () => {
    const { service, company } = calendar();
    const day = (date: string) =>
      service.calendar.days({ from: date, to: date })[0];
    const closed = service.calendar.saveException({
      calendarId: company.id,
      date: "2026-11-16",
      hours: [],
      name: "Sayım",
    });
    expect(closed).toMatchObject({ halfDay: false, behavior: "shift" });
    expect(day("2026-11-16")).toMatchObject({ hours: [], behavior: "shift" });
    service.calendar.saveException({
      calendarId: company.id,
      date: "2026-11-17",
      hours: [],
      halfDay: true,
      behavior: "skip",
    });
    expect(day("2026-11-17")).toMatchObject({
      hours: [{ start: "09:00", end: "13:00" }],
      behavior: "skip",
    });
    // 29 Ekim is worked as usual; the holiday no longer closes it.
    service.calendar.saveException({
      calendarId: company.id,
      date: "2026-10-29",
      hours: [],
      halfDay: true,
      behavior: "work",
    });
    expect(day("2026-10-29")).toMatchObject({
      hours: [{ start: "09:00", end: "18:00" }],
      holidays: [],
      behavior: "work",
    });
    service.calendar.saveException({
      calendarId: company.id,
      date: "2026-11-18",
      hours: [{ start: "10:00", end: "12:00" }],
      halfDay: true,
    });
    expect(day("2026-11-18")?.hours).toEqual([
      { start: "10:00", end: "12:00" },
    ]);
    expect(day("2026-11-19")?.behavior).toBeNull();
    expect(
      refusal(() =>
        service.calendar.saveException({
          calendarId: company.id,
          date: "2026-11-20",
          hours: [],
          halfDay: "yes" as unknown as boolean,
          behavior: "move" as unknown as "shift",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["halfDay", "behavior"]);
  });
});

describe("loading a year's public holidays", () => {
  test("2026: seventeen days, the eves as half days; a day already set is left alone", () => {
    const { service, company } = calendar();
    service.calendar.saveException({
      calendarId: company.id,
      date: "2026-04-23",
      hours: [{ start: "10:00", end: "12:00" }],
      name: "Açık",
    });
    const loaded = service.calendar.loadHolidays({
      calendarId: company.id,
      year: 2026,
    });
    expect(loaded.skipped).toEqual(["2026-04-23"]);
    expect(loaded.created).toHaveLength(16);
    expect(
      loaded.created
        .filter((day) => day.halfDay)
        .map((day) => [day.date, day.behavior])
    ).toEqual([
      ["2026-03-19", "shift"],
      ["2026-05-26", "shift"],
      ["2026-10-28", "shift"],
    ]);
    expect(loaded.created[0]).toMatchObject({
      date: "2026-01-01",
      name: "Yılbaşı",
      hours: [],
      halfDay: false,
      behavior: "shift",
    });
    expect(
      service.calendar
        .days({ from: "2026-10-28", to: "2026-10-29" })
        .map((day) => day.hours)
    ).toEqual([[{ start: "09:00", end: "13:00" }], []]);
    // Loading again changes nothing.
    expect(
      service.calendar.loadHolidays({ calendarId: company.id, year: 2026 })
        .created
    ).toEqual([]);
  });

  test("a calendar that works its eves loads them as workdays; a behavior is given; bad input is refused", () => {
    const { service } = setup();
    const branch = service.calendar.save({
      name: "Şube",
      branch: "kadikoy",
      hours: WEEK,
      halfDays: "workday",
    });
    const loaded = service.calendar.loadHolidays({
      calendarId: branch.id,
      year: 2027,
      behavior: "skip",
    });
    const eve = loaded.created.find((day) => day.halfDay);
    expect(eve?.behavior).toBe("work");
    expect(loaded.created.find((day) => !day.halfDay)?.behavior).toBe("skip");
    expect(
      refusal(() =>
        service.calendar.loadHolidays({
          calendarId: "",
          year: 1899,
          behavior: "move" as unknown as "shift",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["calendarId", "year", "behavior"]);
    expect(
      refusal(() =>
        service.calendar.loadHolidays({ calendarId: branch.id, year: 2036 })
      ).code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        service.calendar.loadHolidays({ calendarId: "nope", year: 2026 })
      ).message
    ).toBe("Çalışma takvimi bulunamadı.");
  });
});

describe("where work that falls on a day goes", () => {
  test("an open day keeps it; a closed day shifts it, skips it, or follows its exception", () => {
    const { service, company } = calendar();
    service.calendar.saveException({
      calendarId: company.id,
      date: "2026-11-18",
      hours: [],
      behavior: "skip",
    });
    service.calendar.saveException({
      calendarId: company.id,
      date: "2026-11-19",
      hours: [],
      behavior: "work",
    });
    expect(service.calendar.place({ date: "2026-11-16" })).toEqual({
      date: "2026-11-16",
      moved: false,
      behavior: null,
    });
    // Sunday: no exception, the fallback (shift by default) moves it to Monday.
    expect(service.calendar.place({ date: "2026-11-15" })).toEqual({
      date: "2026-11-16",
      moved: true,
      behavior: "shift",
    });
    expect(
      service.calendar.place({ date: "2026-11-15", fallback: "skip" })
    ).toEqual({ date: null, moved: false, behavior: "skip" });
    expect(
      service.calendar.place({ date: "2026-11-18", calendarId: company.id })
    ).toEqual({ date: null, moved: false, behavior: "skip" });
    // A worked holiday is open; 29 Ekim (a plain holiday) shifts to Friday.
    expect(service.calendar.place({ date: "2026-11-19" }).moved).toBe(false);
    expect(service.calendar.place({ date: "2026-10-29" })).toMatchObject({
      date: "2026-10-30",
      moved: true,
    });
    expect(
      refusal(() =>
        service.calendar.place({
          date: "16.11.2026",
          fallback: "move" as unknown as "shift",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["date", "fallback"]);
  });

  test("a calendar never open has nowhere to shift to", () => {
    const { service } = setup();
    const never = service.calendar.save({
      name: "Kapalı",
      hours: {},
      observeHolidays: false,
    });
    expect(
      service.calendar.place({ date: "2026-11-16", calendarId: never.id })
    ).toEqual({ date: null, moved: false, behavior: "shift" });
  });
});

describe("marking a resource away", () => {
  test("whole days: one row a day, and what it held then to re-staff", () => {
    const { service, resource } = setup();
    const ali = resource("Usta Ali", "person");
    const job = service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
      startsAt: "2026-11-17T09:00",
      endsAt: "2026-11-17T11:00",
      resources: [{ resourceId: ali }],
    });
    const visit = service.appointments.save({
      startsAt: "2026-11-16T23:00",
      endsAt: "2026-11-17T01:00",
      resources: [{ resourceId: ali }],
    });
    service.appointments.save({
      startsAt: "2026-11-19T09:00",
      endsAt: "2026-11-19T10:00",
      resources: [{ resourceId: ali }],
    });
    const away = service.availability.markAway({
      resourceId: ali,
      from: "2026-11-17",
      to: "2026-11-18",
      note: "Raporlu",
    });
    expect(
      away.rows.map((row) => [row.date, row.start, row.available, row.note])
    ).toEqual([
      ["2026-11-17", null, false, "Raporlu"],
      ["2026-11-18", null, false, "Raporlu"],
    ]);
    expect(away.affected.map((each) => each.ownerId)).toEqual([
      visit.id,
      job.id,
    ]);
    expect(
      service.availability.openHours({
        resourceId: ali,
        from: "2026-11-17",
        to: "2026-11-17",
      })[0]?.hours
    ).toEqual([]);
    expect(
      refusal(() =>
        service.plan.save({
          ownerType: "workorder.work_order",
          ownerId: "wo-2",
          startsAt: "2026-11-18T09:00",
          endsAt: "2026-11-18T10:00",
          resources: [{ resourceId: ali }],
        })
      ).message
    ).toContain("uygun değil");
  });

  test("the same hours each day; one record met twice is listed once", () => {
    const { service, resource } = setup();
    const ali = resource("Usta Ali", "person");
    const long = service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
      startsAt: "2026-11-16T15:00",
      endsAt: "2026-11-17T15:00",
      resources: [{ resourceId: ali }],
    });
    const same = service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-2",
      startsAt: "2026-11-18T14:00",
      endsAt: "2026-11-18T15:00",
      resources: [{ resourceId: ali }],
    });
    const other = service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-3",
      startsAt: "2026-11-18T14:00",
      endsAt: "2026-11-18T15:00",
      resources: [{ resourceId: resource("Usta Veli", "person") }],
    });
    const away = service.availability.markAway({
      resourceId: ali,
      from: "2026-11-16",
      to: "2026-11-18",
      start: "14:00",
      end: "00:00",
    });
    expect(away.rows.map((row) => [row.start, row.end])).toEqual([
      ["14:00", "00:00"],
      ["14:00", "00:00"],
      ["14:00", "00:00"],
    ]);
    expect(away.affected.map((each) => each.ownerId)).toEqual([
      long.id,
      same.id,
    ]);
    expect(away.affected.map((each) => each.ownerId)).not.toContain(other.id);
    const morning = service.availability.markAway({
      resourceId: ali,
      from: "2026-11-18",
      to: "2026-11-18",
      start: "08:00",
      end: "09:00",
    });
    expect(morning.affected).toEqual([]);
  });

  test("bad input is refused", () => {
    const { service, resource } = setup();
    const ali = resource("Usta Ali", "person");
    expect(
      refusal(() =>
        service.availability.markAway({
          resourceId: "",
          from: "x",
          to: "2026-11-18",
          start: "14:00",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["resourceId", "from", "start"]);
    expect(
      refusal(() =>
        service.availability.markAway({
          resourceId: ali,
          from: "2026-11-18",
          to: "2026-11-17",
        })
      ).fields
    ).toEqual([{ field: "to", message: "Bitiş başlangıçtan sonra olmalı." }]);
    // 400 days are allowed, 401 are not.
    expect(
      refusal(() =>
        service.availability.markAway({
          resourceId: ali,
          from: "2026-01-01",
          to: "2027-02-05",
        })
      ).fields
    ).toEqual([{ field: "to", message: "Aralık en çok 400 gün olabilir." }]);
    expect(
      service.availability.markAway({
        resourceId: ali,
        from: "2026-01-01",
        to: "2027-02-04",
      }).rows
    ).toHaveLength(400);
    expect(
      refusal(() =>
        service.availability.markAway({
          resourceId: "nope",
          from: "2026-11-17",
          to: "2026-11-17",
        })
      ).message
    ).toBe("Kaynak bulunamadı.");
  });
});
