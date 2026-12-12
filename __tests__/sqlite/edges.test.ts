import { DataError } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  isSchedulingError,
  validateCalendarExceptionInput,
} from "../../lib/index";
import { refusal, setup, WEEK } from "../support/scheduling";

// The edges: a missing version, unsorted hours, a midnight-crossing holding, ties.

describe("edges", () => {
  test("a change without its version is refused as an input to correct, for every record", () => {
    const { service, resource } = setup();
    const r = resource("R", "lift");
    const stale = (work: () => unknown) => {
      try {
        work();
      } catch (error) {
        if (error instanceof DataError) return error.code;
        if (isSchedulingError(error))
          return `${error.code}:${error.fields.map((f) => f.field).join(",")}`;
        return String(error);
      }
      return "none";
    };
    const res = service.resources.get(r);
    expect(
      stale(() => service.resources.save({ ...res, id: r, version: undefined }))
    ).toBe("INVALID:version");
    const calendar = service.calendar.save({ name: "F", hours: WEEK });
    expect(
      stale(() =>
        service.calendar.save({
          ...calendar,
          id: calendar.id,
          version: undefined,
        })
      )
    ).toBe("INVALID:version");
    const day = service.calendar.saveException({
      calendarId: calendar.id,
      date: "2026-11-23",
      hours: [],
    });
    expect(
      stale(() =>
        service.calendar.saveException({
          id: day.id,
          calendarId: calendar.id,
          date: "2026-11-23",
          hours: [],
        })
      )
    ).toBe("INVALID:version");
    const a = service.appointments.save({
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
      resources: [{ resourceId: r }],
    });
    expect(
      stale(() =>
        service.appointments.save({ ...a, id: a.id, version: undefined })
      )
    ).toBe("INVALID:version");
    const p = service.plan.save({
      ownerType: "t",
      ownerId: "1",
      startsAt: "2026-11-17T10:00",
      endsAt: "2026-11-17T11:00",
      resources: [{ resourceId: r }],
    });
    expect(
      stale(() => service.plan.save({ ...p, id: p.id, version: undefined }))
    ).toBe("INVALID:version");
    const series = service.sessions.saveSeries({
      kind: "event",
      durationMin: 30,
      resources: [{ resourceId: r }],
      rule: {
        schema: 1,
        frequency: "daily",
        start: "2026-11-18",
        time: "10:00",
        end: { count: 1 },
      },
    });
    expect(series.series.until).toBe("2026-11-18");
    expect(
      stale(() =>
        service.sessions.saveSeries({
          ...series.series,
          id: series.series.id,
          version: undefined,
        })
      )
    ).toBe("INVALID:version");
    const s = service.sessions.save({
      kind: "event",
      startsAt: "2026-11-19T10:00",
      durationMin: 30,
      resources: [{ resourceId: r }],
    });
    expect(
      stale(() => service.sessions.save({ ...s, id: s.id, version: undefined }))
    ).toBe("INVALID:version");
    // An edit of a cancelled appointment holds nothing, so it meets nothing.
    service.appointments.cancel(a.id, "x");
    const back = service.appointments.get(a.id);
    expect(
      service.appointments.save({
        ...back,
        id: a.id,
        version: back.version,
        startsAt: "2026-11-17T10:00",
        endsAt: "2026-11-17T11:00",
      }).status
    ).toBe("cancelled");
    expect(
      service.plan.check({
        ownerType: "t",
        ownerId: "2",
        startsAt: "2026-11-17T10:30",
        endsAt: "2026-11-17T11:30",
        resources: [{ resourceId: r }],
      })
    ).toHaveLength(1);
    const av = service.availability.save({
      resourceId: r,
      weekday: 1,
      start: "09:00",
      end: "18:00",
    });
    expect(
      stale(() =>
        service.availability.save({
          ...av,
          id: av.id,
          resourceId: r,
          version: undefined,
        })
      )
    ).toBe("INVALID:version");
  });

  test("hours are stored in order; an exception without a date is refused", () => {
    const { service } = setup();
    const calendar = service.calendar.save({
      name: "F",
      hours: {
        "2": [{ start: "14:00", end: "18:00" }],
        "1": [
          { start: "13:00", end: "18:00" },
          { start: "08:00", end: "09:00" },
          { start: "10:00", end: "12:00" },
        ],
      },
    });
    expect(calendar.hours["1"]?.map((range) => range.start)).toEqual([
      "08:00",
      "10:00",
      "13:00",
    ]);
    expect(Object.keys(calendar.hours)).toEqual(["1", "2"]);
    const day = service.calendar.saveException({
      calendarId: calendar.id,
      date: "2026-11-16",
      hours: [
        { start: "13:00", end: "14:00" },
        { start: "08:00", end: "09:00" },
        { start: "10:00", end: "11:00" },
      ],
    });
    expect(day.hours.map((range) => range.start)).toEqual([
      "08:00",
      "10:00",
      "13:00",
    ]);
    expect(
      Object.keys(
        validateCalendarExceptionInput({
          calendarId: "c",
          hours: [null as never],
        } as never)
      )
    ).toEqual(["date", "hours"]);
  });

  test("resources free at the same time come in their order, then by name", () => {
    const { service, resource } = setup();
    const b = resource("B", "lift");
    const a = resource("A", "lift");
    const c = resource("C", "lift", { sortOrder: -1 });
    service.plan.save({
      ownerType: "t",
      ownerId: "1",
      startsAt: "2026-11-16T09:00",
      endsAt: "2026-11-16T12:00",
      resources: [{ resourceId: c }],
    });
    expect(
      service.resources
        .firstFree({ at: "2026-11-16T10:00" })
        .map((f) => f.resource.id)
    ).toEqual([a, b, c]);
    expect(
      service.resources
        .firstFree({ at: "2026-11-16T13:00" })
        .map((f) => f.resource.id)
    ).toEqual([c, a, b]);
  });

  test("a closed roll call frees no seat to offer; a cancellation with no window is on time; a kept occurrence leaves the series", () => {
    const { service, resource } = setup();
    const t = resource("T", "person");
    const lesson = service.sessions.save({
      kind: "event",
      startsAt: "2026-11-16T10:00",
      durationMin: 60,
      capacity: 1,
      resources: [{ resourceId: t }],
    });
    service.attendance.enroll(lesson.id, "a");
    service.attendance.enroll(lesson.id, "b");
    service.attendance.close(lesson.id);
    expect(service.attendance.cancel(lesson.id, "a").status).toBe(
      "cancelled_on_time"
    );
    expect(
      service.attendance.list(lesson.id).find((row) => row.contactId === "b")
        ?.status
    ).toBe("waiting");

    const input = {
      kind: "event",
      durationMin: 30,
      resources: [{ resourceId: t }],
      rule: {
        schema: 1,
        frequency: "weekly",
        start: "2026-11-17",
        time: "09:00",
        end: { count: 3 },
      },
    };
    const saved = service.sessions.saveSeries(input);
    const last = saved.created[2]?.id as string;
    service.attendance.enroll(last, "ali");
    const moved = service.sessions.saveSeries({
      ...input,
      id: saved.series.id,
      version: saved.series.version,
      rule: { ...input.rule, end: { count: 2 } },
    });
    expect(moved.kept).toEqual([last]);
    expect(moved.removed).toEqual([]);
    const preview = service.sessions.previewSeries({
      ...input,
      id: saved.series.id,
    });
    expect(preview.map((o) => [o.sessionId !== null, o.conflicts])).toEqual([
      [true, []],
      [true, []],
      [true, []],
    ]);
    expect(refusal(() => service.sessions.remove(last, 1)).code).toBe(
      "BLOCKED"
    );
  });
});
