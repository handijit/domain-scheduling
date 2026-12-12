import { DataError } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { refusal, setup, WEEK } from "../support/scheduling";

// A record whose parts are other rows (a calendar's days, a resource's hours, a series'
// sessions, a session's participants): a write of a part moves the record's `version`, so a copy
// read before is stale (data contract §3). A write that changes nothing moves nothing.

/** The code a stale save throws: data's `VERSION_CONFLICT`. */
const staleCode = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (error instanceof DataError) return error.code;
    throw error;
  }
  return "none";
};

describe("a calendar's days", () => {
  test("should move the calendar's version on a day saved, changed, removed or loaded", () => {
    const { service } = setup();
    const calendar = service.calendar.save({ name: "Firma", hours: WEEK });
    const day = service.calendar.saveException({
      calendarId: calendar.id,
      date: "2026-11-23",
      hours: [],
      name: "Bakım",
    });
    expect(service.calendar.get(calendar.id).version).toBe(2);
    expect(
      staleCode(() => service.calendar.save({ ...calendar, name: "Firma 2" }))
    ).toBe("VERSION_CONFLICT");

    // The same day again changes nothing.
    service.calendar.saveException({
      calendarId: calendar.id,
      date: "2026-11-23",
      hours: [],
      name: "Bakım",
    });
    expect(service.calendar.get(calendar.id).version).toBe(2);
    const changed = service.calendar.saveException({
      id: day.id,
      version: day.version,
      calendarId: calendar.id,
      date: "2026-11-23",
      hours: [{ start: "10:00", end: "12:00" }],
    });
    expect(service.calendar.get(calendar.id).version).toBe(3);
    service.calendar.removeException(changed.id, changed.version);
    expect(service.calendar.get(calendar.id).version).toBe(4);

    expect(
      service.calendar.loadHolidays({ calendarId: calendar.id, year: 2026 })
        .created
    ).toHaveLength(17);
    expect(service.calendar.get(calendar.id).version).toBe(5);
    expect(
      service.calendar.loadHolidays({ calendarId: calendar.id, year: 2026 })
        .created
    ).toHaveLength(0);
    expect(service.calendar.get(calendar.id).version).toBe(5);
    const fresh = service.calendar.get(calendar.id);
    expect(service.calendar.save({ ...fresh, name: "Merkez" }).version).toBe(6);
  });
});

describe("a resource's hours", () => {
  test("should move the resource's version on hours saved, changed, removed or marked away", () => {
    const { service, resource } = setup();
    const id = resource("Usta Ali");
    const read = service.resources.get(id);
    const row = service.availability.save({
      resourceId: id,
      weekday: 1,
      start: "09:00",
      end: "18:00",
    });
    expect(service.resources.get(id).version).toBe(2);
    expect(
      staleCode(() => service.resources.save({ ...read, name: "Usta Veli" }))
    ).toBe("VERSION_CONFLICT");
    // The same hours saved again change nothing.
    service.availability.save({ ...row, version: row.version });
    expect(service.resources.get(id).version).toBe(2);
    const later = service.availability.save({
      ...row,
      version: row.version,
      end: "17:00",
    });
    expect(service.resources.get(id).version).toBe(3);
    service.availability.remove(later.id, later.version);
    expect(service.resources.get(id).version).toBe(4);
    service.availability.markAway({
      resourceId: id,
      from: "2026-11-16",
      to: "2026-11-17",
    });
    expect(service.resources.get(id).version).toBe(5);
  });
});

describe("a removed record's parts", () => {
  test("should take away the hours of a removed resource and a day of a removed calendar", () => {
    const { service, resource } = setup();
    const id = resource("Usta Ali");
    const row = service.availability.save({
      resourceId: id,
      weekday: 1,
      start: "09:00",
      end: "18:00",
    });
    service.resources.remove(id, service.resources.get(id).version);
    expect(service.availability.remove(row.id, row.version).version).toBe(2);
    const calendar = service.calendar.save({ name: "Firma", hours: WEEK });
    const day = service.calendar.saveException({
      calendarId: calendar.id,
      date: "2026-11-23",
      hours: [],
    });
    service.calendar.remove(
      calendar.id,
      service.calendar.get(calendar.id).version
    );
    expect(service.calendar.removeException(day.id, day.version).version).toBe(
      2
    );
  });
});

describe("a series' sessions", () => {
  const series = {
    kind: "group",
    durationMin: 60,
    groupType: "membership.group",
    groupId: "g-1",
    rule: {
      schema: 1,
      frequency: "weekly",
      start: "2026-11-17",
      time: "18:00",
      end: { count: 3 },
    },
  };

  test("should move the series' version when one of its sessions is changed, cancelled, held or removed", () => {
    const { service, resource } = setup();
    const teacher = resource("Öğretmen");
    const saved = service.sessions.saveSeries({
      ...series,
      resources: [{ resourceId: teacher }],
    });
    expect(saved.series.version).toBe(1);
    const [first, second, third] = saved.created;
    const version = () => service.sessions.getSeries(saved.series.id).version;

    service.sessions.save({
      ...(first as NonNullable<typeof first>),
      id: first?.id,
      version: first?.version,
      startsAt: "2026-11-17T19:00",
    });
    expect(version()).toBe(2);
    service.sessions.cancel(second?.id as string, "Tatil");
    expect(version()).toBe(3);
    service.attendance.close(third?.id as string);
    expect(version()).toBe(4);
    expect(
      staleCode(() =>
        service.sessions.saveSeries({
          ...series,
          id: saved.series.id,
          version: 1,
          resources: [{ resourceId: teacher }],
        })
      )
    ).toBe("VERSION_CONFLICT");

    // A session of no series moves no series.
    const alone = service.sessions.save({
      kind: "group",
      startsAt: "2026-11-30T10:00",
      durationMin: 30,
      resources: [{ resourceId: teacher }],
    });
    service.sessions.remove(alone.id, alone.version);
    service.sessions.cancel(
      service.sessions.save({
        kind: "group",
        startsAt: "2026-12-01T10:00",
        durationMin: 30,
        resources: [{ resourceId: teacher }],
      }).id,
      "Yok"
    );
    expect(version()).toBe(4);
  });

  test("should move the series' version when a save changed only its sessions, and remove one by hand", () => {
    const { service, resource } = setup();
    const teacher = resource("Öğretmen");
    const saved = service.sessions.saveSeries({
      ...series,
      resources: [{ resourceId: teacher }],
    });
    const [first] = saved.created;
    service.sessions.remove(first?.id as string, first?.version as number);
    expect(service.sessions.getSeries(saved.series.id).version).toBe(2);
    // The same series saved again writes the removed occurrence back: only a part changed.
    const again = service.sessions.saveSeries({
      ...series,
      id: saved.series.id,
      version: 2,
      resources: [{ resourceId: teacher }],
    });
    expect(again.created).toHaveLength(1);
    expect(again.series.version).toBe(3);
    expect(service.sessions.getSeries(saved.series.id).version).toBe(3);
    // Nothing changed: nothing moves.
    expect(
      service.sessions.saveSeries({
        ...series,
        id: saved.series.id,
        version: 3,
        resources: [{ resourceId: teacher }],
      }).series.version
    ).toBe(3);
  });
});

describe("a session's participants", () => {
  test("should move the session's version once a write of participants, never for one that changes nothing", () => {
    const { service, resource, setNow } = setup();
    const teacher = resource("Eğitmen");
    const lesson = service.sessions.save({
      kind: "group",
      startsAt: "2026-11-13T15:00",
      durationMin: 60,
      capacity: 1,
      resources: [{ resourceId: teacher }],
    });
    const version = () => service.sessions.get(lesson.id).version;
    service.attendance.enroll(lesson.id, "a");
    expect(version()).toBe(2);
    expect(
      staleCode(() => service.sessions.save({ ...lesson, title: "Ders" }))
    ).toBe("VERSION_CONFLICT");
    service.attendance.enroll(lesson.id, "b");
    expect(version()).toBe(3);
    // A cancellation that offers the freed seat moves it once.
    service.attendance.cancel(lesson.id, "a");
    expect(version()).toBe(4);
    service.attendance.acceptOffer(lesson.id, "b");
    expect(version()).toBe(5);
    service.attendance.mark(lesson.id, "b", "present", "manual");
    expect(version()).toBe(6);
    // The same mark again, or one from another source: the status is the same.
    service.attendance.mark(lesson.id, "b", "present", "manual");
    expect(version()).toBe(6);
    service.attendance.mark(lesson.id, "b", "present", "card");
    expect(version()).toBe(7);
    // An offer that runs out passes the seat on; the sweep moves the session once.
    const full = service.sessions.save({
      kind: "group",
      startsAt: "2026-11-14T15:00",
      durationMin: 60,
      capacity: 1,
      resources: [{ resourceId: teacher }],
    });
    service.attendance.enroll(full.id, "x");
    service.attendance.enroll(full.id, "y");
    service.attendance.enroll(full.id, "z");
    service.attendance.cancel(full.id, "x");
    const before = service.sessions.get(full.id).version;
    setNow("2026-11-13T12:00:00.000Z");
    expect(service.attendance.expireOffers()).toMatchObject({
      expired: [{ contactId: "y" }],
      offered: [{ contactId: "z" }],
    });
    expect(service.sessions.get(full.id).version).toBe(before + 1);
    expect(service.attendance.expireOffers().expired).toHaveLength(0);
    expect(service.sessions.get(full.id).version).toBe(before + 1);
  });

  test("should name the participant's status when there is no offer to accept", () => {
    const { service, resource } = setup();
    const teacher = resource("Eğitmen");
    const lesson = service.sessions.save({
      kind: "group",
      startsAt: "2026-11-13T15:00",
      durationMin: 60,
      resources: [{ resourceId: teacher }],
    });
    const none = refusal(() => service.attendance.acceptOffer(lesson.id, "x"));
    expect([none.code, none.details]).toEqual([
      "WRONG_STATUS",
      { reason: "noOffer", status: null },
    ]);
    service.attendance.enroll(lesson.id, "x");
    expect(
      refusal(() => service.attendance.acceptOffer(lesson.id, "x")).details
    ).toEqual({ reason: "noOffer", status: "enrolled" });
  });
});
