import { describe, expect, test } from "vitest";

import type { Conflict, Session } from "../../lib/index";
import { refusal, setup } from "../support/scheduling";

// Kurs Otomasyon V01, scenario 7 and the series: a lesson holds its group's teacher and room;
// the same teacher or room at that hour is refused across branches, with a minimal view of a
// branch outside the user's scope; a countable resource refuses more units than it has.

const BRANCHES: Record<string, string> = {
  kadikoy: "Kadıköy",
  atasehir: "Ataşehir",
};

const school = (visible: (branch: string | null) => boolean = () => true) => {
  const s = setup({
    scope: {
      visible,
      branchName: (branch) =>
        branch === null ? null : (BRANCHES[branch] ?? branch),
    },
  });
  const teacher = s.resource("Öğretmen T", "person");
  const roomK = s.resource("Derslik K1", "object", { branch: "kadikoy" });
  const roomA = s.resource("Derslik A1", "object", { branch: "atasehir" });
  return { ...s, teacher, roomK, roomA };
};

const lesson = {
  kind: "group_lesson",
  durationMin: 90,
  groupType: "membership.group",
};

describe("sessions", () => {
  test("V01: a teacher in Kadıköy on Tuesday 18:00–19:30 cannot take an Ataşehir lesson at 19:00", () => {
    const { service, teacher, roomK, roomA } = school();
    const tuesday = service.sessions.save({
      ...lesson,
      startsAt: "2026-11-17T18:00",
      groupId: "g-b1",
      groupName: "B1 grubu",
      branch: "kadikoy",
      resources: [{ resourceId: teacher }, { resourceId: roomK }],
    });
    expect(tuesday).toMatchObject({
      endsAt: "2026-11-17T19:30",
      status: "planned",
      detached: false,
    });
    const clash = refusal(() =>
      service.sessions.save({
        ...lesson,
        durationMin: 60,
        startsAt: "2026-11-17T19:00",
        groupId: "g-a2",
        branch: "atasehir",
        resources: [{ resourceId: teacher }, { resourceId: roomA }],
      })
    );
    expect(clash.code).toBe("CONFLICT");
    expect(clash.message).toContain(
      "Kadıköy, Salı 18:00–19:30 (17.11.2026), B1 grubu"
    );
    expect(clash.message.startsWith("Öğretmen T bu saatte dolu")).toBe(true);
    // The room alone is refused just the same.
    const room = refusal(() =>
      service.sessions.save({
        ...lesson,
        startsAt: "2026-11-17T17:00",
        groupId: "g-x",
        resources: [{ resourceId: roomK }],
      })
    );
    expect(room.message).toContain("Derslik K1 bu saatte dolu");
    // An administrator overrides with a reason: the journal keeps an event row.
    const forced = service.sessions.save(
      {
        ...lesson,
        durationMin: 60,
        startsAt: "2026-11-17T19:00",
        groupId: "g-a2",
        branch: "atasehir",
        resources: [{ resourceId: teacher }, { resourceId: roomA }],
      },
      { override: { reason: "Telafi haftası" } }
    );
    expect(forced.overrideReason).toBe("Telafi haftası");
  });

  test("S4: a lesson outside the user's scope is named by branch, day, hours and group only", () => {
    const { service, teacher, roomK, roomA } = school(
      (branch) => branch === "atasehir"
    );
    service.sessions.save({
      ...lesson,
      startsAt: "2026-11-17T18:00",
      title: "Gizli başlık",
      groupId: "g-b1",
      groupName: "B1 grubu",
      branch: "kadikoy",
      resources: [{ resourceId: teacher }, { resourceId: roomK }],
    });
    const clash = refusal(() =>
      service.sessions.save({
        ...lesson,
        startsAt: "2026-11-17T19:00",
        groupId: "g-a2",
        branch: "atasehir",
        resources: [{ resourceId: teacher }, { resourceId: roomA }],
      })
    );
    const [conflict] = clash.details.conflicts as Conflict[];
    expect(conflict?.item).toEqual({
      visible: false,
      branchName: "Kadıköy",
      groupName: "B1 grubu",
      startsAt: "2026-11-17T18:00",
      endsAt: "2026-11-17T19:30",
    });
    expect(clash.message).not.toContain("Gizli");
  });

  test("scenario 7: eight machines, a group lesson on six, a private lesson on three is refused", () => {
    const { service, counts } = setup();
    counts.set("machines", 8);
    const machines = service.resources.save({
      kind: "countable",
      name: "Kondisyon aletleri",
      subjectType: "asset.countable",
      subjectId: "machines",
    }).id;
    service.sessions.save({
      kind: "group_lesson",
      startsAt: "2026-11-18T10:00",
      durationMin: 60,
      resources: [{ resourceId: machines, quantity: 6 }],
    });
    const over = refusal(() =>
      service.sessions.save({
        kind: "private",
        startsAt: "2026-11-18T10:30",
        durationMin: 60,
        resources: [{ resourceId: machines, quantity: 3 }],
      })
    );
    expect(over.message).toBe(
      "Kondisyon aletleri için aynı anda en çok 8 birim kullanılabilir; bu kayıtla 9 olur: Çarşamba 10:00–11:00 (18.11.2026)."
    );
    expect((over.details.conflicts as Conflict[])[0]).toMatchObject({
      kind: "capacity",
      capacity: 8,
      used: 9,
    });
    // Two fit.
    expect(
      service.sessions.save({
        kind: "private",
        startsAt: "2026-11-18T10:30",
        durationMin: 60,
        resources: [{ resourceId: machines, quantity: 2 }],
      }).resources
    ).toEqual([{ resourceId: machines, quantity: 2 }]);
    // More than it has on its own.
    const alone = service.sessions.check({
      kind: "private",
      startsAt: "2026-11-19T10:00",
      durationMin: 30,
      resources: [{ resourceId: machines, quantity: 9 }],
    });
    expect(alone[0]).toMatchObject({ kind: "capacity", item: null, used: 9 });
  });

  test("a series: preview with conflicts, save with a key per occurrence, save again changes nothing twice", () => {
    const { service, teacher, roomK } = school();
    const blocker = service.sessions.save({
      ...lesson,
      startsAt: "2026-11-24T18:30",
      durationMin: 30,
      resources: [{ resourceId: roomK }],
      groupId: "g-deneme",
      groupName: "Deneme",
    });
    const input = {
      ...lesson,
      groupId: "g-b1",
      groupName: "B1 grubu",
      branch: "kadikoy",
      resources: [{ resourceId: teacher }, { resourceId: roomK }],
      rule: {
        schema: 1,
        frequency: "weekly",
        start: "2026-11-17",
        time: "18:00",
        end: { count: 4 },
      },
    };
    const preview = service.sessions.previewSeries(input);
    expect(preview.map((o) => o.startsAt)).toEqual([
      "2026-11-17T18:00",
      "2026-11-24T18:00",
      "2026-12-01T18:00",
      "2026-12-08T18:00",
    ]);
    expect(preview.map((o) => o.conflicts.length)).toEqual([0, 1, 0, 0]);
    expect(refusal(() => service.sessions.saveSeries(input)).message).toContain(
      "Derslik K1 bu saatte dolu"
    );
    service.sessions.remove(blocker.id, blocker.version);

    const saved = service.sessions.saveSeries(input);
    expect(saved.series.until).toBe("2026-12-08");
    expect(saved.created).toHaveLength(4);
    expect(new Set(saved.created.map((s) => s.occurrenceKey)).size).toBe(4);
    expect(
      saved.created[0]?.occurrenceKey?.startsWith(`${saved.series.id}:`)
    ).toBe(true);
    const again = service.sessions.saveSeries({
      ...input,
      id: saved.series.id,
      version: saved.series.version,
    });
    expect(again).toMatchObject({
      created: [],
      updated: [],
      removed: [],
      kept: [],
    });
    expect(service.sessions.list({ seriesId: saved.series.id })).toHaveLength(
      4
    );
    expect(
      service.sessions
        .previewSeries({ ...input, id: saved.series.id })
        .every((o) => o.sessionId !== null)
    ).toBe(true);

    // One session moved by hand stays where it is; one with a participant too.
    const [first, second, third] = saved.created;
    const moved = service.sessions.save({
      ...input,
      id: second?.id,
      version: second?.version,
      startsAt: "2026-11-25T18:00",
    });
    expect(moved.detached).toBe(true);
    service.attendance.enroll(third?.id as string, "student-1");
    // A session moved by hand is a part of the series: the series' version moved with it.
    const current = service.sessions.getSeries(saved.series.id);
    expect(current.version).toBe(again.series.version + 1);
    // The series moves to 19:00 and runs three weeks.
    const shifted = service.sessions.saveSeries({
      ...input,
      id: saved.series.id,
      version: current.version,
      rule: { ...input.rule, time: "19:00", end: { count: 3 } },
    });
    expect(shifted.updated.map((s) => s.id)).toEqual([first?.id]);
    expect(shifted.updated[0]?.startsAt).toBe("2026-11-17T19:00");
    expect(shifted.kept.toSorted()).toEqual([second?.id, third?.id].toSorted());
    expect(shifted.removed).toEqual([saved.created[3]?.id]);
    expect(service.sessions.getSeries(saved.series.id).until).toBe(
      "2026-12-01"
    );
    expect(service.sessions.listSeries()).toHaveLength(1);
  });

  test("a series up to a date, a rule without an end needs one, and too many occurrences are refused", () => {
    const { service, teacher } = school();
    const base = {
      kind: "event",
      durationMin: 30,
      resources: [{ resourceId: teacher }],
    };
    expect(
      refusal(() =>
        service.sessions.saveSeries({
          ...base,
          rule: {
            schema: 1,
            frequency: "daily",
            start: "2026-11-16",
            time: "08:00",
          },
        })
      ).fields
    ).toEqual([
      { field: "until", message: "Kuralın bitişi yoksa son tarihi girin." },
    ]);
    const daily = service.sessions.saveSeries({
      ...base,
      rule: {
        schema: 1,
        frequency: "daily",
        start: "2026-11-16",
        time: "08:00",
      },
      until: "2026-11-18",
    });
    expect(daily.created).toHaveLength(3);
    const dated = service.sessions.saveSeries({
      ...base,
      rule: {
        schema: 1,
        frequency: "weekly",
        start: "2027-01-04",
        time: "12:00",
        end: { until: "2027-01-18" },
      },
    });
    expect(dated.series.until).toBe("2027-01-18");
    expect(
      refusal(() =>
        service.sessions.saveSeries({
          ...base,
          rule: {
            schema: 1,
            frequency: "daily",
            start: "2027-02-01",
            time: "06:00",
          },
          until: "2030-12-31",
        })
      ).code
    ).toBe("LIMIT_REACHED");
    expect(
      refusal(() =>
        service.sessions.saveSeries({
          ...base,
          rule: { schema: 1, frequency: "daily", start: "2026-11-16" },
          until: "2026-11-20",
        })
      ).fields
    ).toEqual([
      { field: "rule", message: "Seansın başlama saati kuralda olmalı." },
    ]);
    expect(
      refusal(() =>
        service.sessions.saveSeries({
          ...base,
          rule: { schema: 1, meter: "km", every: 10, start: 0 },
          until: "2026-11-20",
        })
      ).fields[0]?.field
    ).toBe("rule");
    expect(
      refusal(() =>
        service.sessions.saveSeries({ ...base, rule: { schema: 2 } })
      ).fields[0]?.field
    ).toBe("rule");
    // A preview of a stretch, and a stretch the wrong way round.
    expect(
      service.sessions
        .previewSeries(
          {
            ...base,
            rule: {
              schema: 1,
              frequency: "daily",
              start: "2026-12-01",
              time: "07:00",
            },
            until: "2026-12-31",
          },
          { from: "2026-12-10", to: "2026-12-11" }
        )
        .map((o) => o.startsAt)
    ).toEqual(["2026-12-10T07:00", "2026-12-11T07:00"]);
    expect(
      refusal(() =>
        service.sessions.previewSeries(
          {
            ...base,
            rule: {
              schema: 1,
              frequency: "daily",
              start: "2026-12-01",
              time: "07:00",
            },
            until: "2026-12-31",
          },
          { from: "2026-12-10", to: "2026-12-01" }
        )
      ).fields[0]?.field
    ).toBe("to");
    expect(
      refusal(() =>
        service.sessions.previewSeries(
          {
            ...base,
            rule: {
              schema: 1,
              frequency: "daily",
              start: "2026-12-01",
              time: "07:00",
            },
            until: "2026-12-31",
          },
          { from: "x" }
        )
      ).fields[0]?.field
    ).toBe("from");
  });

  test("a series that skips holidays outside the calendar's years is refused in Turkish", () => {
    const { service, teacher } = school();
    const outside = refusal(() =>
      service.sessions.saveSeries({
        kind: "event",
        durationMin: 30,
        resources: [{ resourceId: teacher }],
        rule: {
          schema: 1,
          frequency: "yearly",
          start: "2034-01-02",
          time: "09:00",
          end: { count: 5 },
          nonBusinessDay: { action: "skip" },
        },
      })
    );
    expect(outside.code).toBe("INVALID");
  });

  test("a cancelled session is taken back with its participants", () => {
    let locked = false;
    const { service, resource, events } = setup({
      writeGuard: (event) =>
        locked && event.op === "reopen" ? "Bu dönem kapandı." : undefined,
    });
    const teacher = resource("Öğretmen", "person");
    const series = service.sessions.saveSeries({
      kind: "group_lesson",
      durationMin: 60,
      resources: [{ resourceId: teacher }],
      rule: {
        schema: 1,
        frequency: "weekly",
        start: "2026-11-09",
        time: "10:00",
        end: { count: 2 },
      },
    }).series;
    const [first, second] = service.sessions.list({ seriesId: series.id });
    const past = first as Session;
    const next = second as Session;
    expect(
      refusal(() => service.sessions.reopen(past.id, past.version)).code
    ).toBe("WRONG_STATUS");

    service.attendance.mark(past.id, "student-1", "present", "manual");
    service.attendance.close(past.id);
    const held = service.sessions.cancel(past.id, "Yanlışlıkla");
    locked = true;
    expect(
      refusal(() => service.sessions.reopen(past.id, held.version)).code
    ).toBe("PERIOD_LOCKED");
    locked = false;
    // Its roll call was closed before the cancellation: it is done again.
    expect(service.sessions.reopen(past.id, held.version)).toMatchObject({
      status: "done",
      cancelReason: null,
      cancelledAt: null,
    });
    expect(events.at(-1)).toEqual({
      type: "scheduling.session.reopened",
      sessionId: past.id,
      contactIds: ["student-1"],
    });

    const cancelled = service.sessions.cancel(next.id, "Öğretmen hasta");
    const taken = service.sessions.save({
      kind: "private",
      startsAt: next.startsAt,
      durationMin: 30,
      resources: [{ resourceId: teacher }],
    });
    expect(
      refusal(() => service.sessions.reopen(next.id, cancelled.version)).code
    ).toBe("CONFLICT");
    service.sessions.remove(taken.id, taken.version);
    expect(service.sessions.reopen(next.id, cancelled.version).status).toBe(
      "planned"
    );

    const single = service.sessions.save({
      kind: "private",
      startsAt: "2026-11-20T10:00",
      durationMin: 30,
      resources: [{ resourceId: teacher }],
    });
    const off = service.sessions.cancel(single.id, "Yanlışlıkla");
    expect(service.sessions.reopen(single.id, off.version).seriesId).toBeNull();
  });

  test("cancel, remove, the lists and the write guard of a closed term", () => {
    let closed = false;
    const s = setup({
      writeGuard: (event) =>
        closed && (event.session?.groupId ?? event.value.groupId) === "g-old"
          ? "Bu dönem kapandı; derse ve yoklamaya yazılamaz."
          : undefined,
    });
    const { service, events } = s;
    const teacher = s.resource("Öğretmen", "person");
    const old = service.sessions.save({
      kind: "group_lesson",
      startsAt: "2026-11-16T10:00",
      durationMin: 60,
      groupType: "membership.group",
      groupId: "g-old",
      groupName: "Eski",
      resources: [{ resourceId: teacher }],
    });
    service.attendance.mark(old.id, "student-1", "present", "manual");
    closed = true;
    expect(
      refusal(() =>
        service.attendance.mark(old.id, "student-2", "present", "manual")
      )
    ).toMatchObject({
      code: "PERIOD_LOCKED",
      message: "Bu dönem kapandı; derse ve yoklamaya yazılamaz.",
    });
    expect(
      refusal(() =>
        service.sessions.save({
          kind: "group_lesson",
          startsAt: "2026-11-23T10:00",
          durationMin: 60,
          groupType: "membership.group",
          groupId: "g-old",
          resources: [{ resourceId: teacher }],
        })
      ).code
    ).toBe("PERIOD_LOCKED");
    expect(refusal(() => service.sessions.cancel(old.id, "Kapalı")).code).toBe(
      "PERIOD_LOCKED"
    );
    closed = false;

    expect(
      refusal(() => service.sessions.remove(old.id, old.version)).code
    ).toBe("BLOCKED");
    expect(refusal(() => service.sessions.cancel(old.id, " ")).code).toBe(
      "INVALID"
    );
    const cancelled = service.sessions.cancel(old.id, "Öğretmen hasta");
    expect(cancelled).toMatchObject({
      status: "cancelled",
      cancelReason: "Öğretmen hasta",
    });
    expect(events.at(-1)).toEqual({
      type: "scheduling.session.cancelled",
      sessionId: old.id,
      reason: "Öğretmen hasta",
      contactIds: ["student-1"],
    });
    expect(refusal(() => service.sessions.cancel(old.id, "Yine")).code).toBe(
      "WRONG_STATUS"
    );
    expect(
      refusal(() =>
        service.sessions.save({
          ...cancelled,
          id: cancelled.id,
          version: cancelled.version,
        })
      ).code
    ).toBe("WRONG_STATUS");
    // The teacher is free again at that hour.
    const other = service.sessions.save({
      kind: "private",
      startsAt: "2026-11-16T10:00",
      durationMin: 30,
      resources: [{ resourceId: teacher }],
      branch: "b1",
    });
    expect(
      service.sessions
        .list({ from: "2026-11-16", to: "2026-11-16" })
        .map((x) => x.id)
    ).toEqual([old.id, other.id]);
    expect(
      service.sessions
        .list({ from: "2026-11-16T10:15", to: "2026-11-16T10:20" })
        .map((x) => x.id)
    ).toEqual([old.id, other.id]);
    expect(service.sessions.list({ status: "cancelled" })).toHaveLength(1);
    expect(
      service.sessions.list({
        groupType: "membership.group",
        groupId: "g-old",
        kind: "group_lesson",
      })
    ).toHaveLength(1);
    expect(
      service.sessions
        .list({ resourceId: teacher, branch: "b1" })
        .map((x) => x.id)
    ).toEqual([other.id]);
    expect(service.sessions.list()).toHaveLength(2);
    const removed = service.sessions.remove(other.id, other.version);
    expect(removed.id).toBe(other.id);
    expect(refusal(() => service.sessions.get(other.id)).message).toBe(
      "Seans bulunamadı."
    );
    expect(refusal(() => service.sessions.getSeries(other.id)).message).toBe(
      "Tekrarlayan seans bulunamadı."
    );
    expect(
      refusal(() =>
        service.sessions.check({
          kind: "Bad",
          startsAt: "x",
          durationMin: 0,
          resources: [],
        })
      ).code
    ).toBe("INVALID");
  });
});
