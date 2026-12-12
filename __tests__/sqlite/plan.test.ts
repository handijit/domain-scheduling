import { describe, expect, test } from "vitest";

import { createSchedulingService } from "../../lib/sqlite";
import { refusal, setup, WEEK } from "../support/scheduling";

// The resource plan of an engine's records, the board, occupancy, the term distribution, the
// derived holdings' rebuild, and the speed budgets of the calendar board.

describe("the resource plan", () => {
  test("a work order on a lift and a mechanic, moved, listed, checked and taken off", () => {
    const { service, resource } = setup();
    const lift = resource("Lift", "lift");
    const mechanic = resource("Usta", "person");
    const entry = service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
      title: "34 ABC 123",
      startsAt: "2026-11-16T09:00",
      endsAt: "2026-11-16T12:00",
      resources: [{ resourceId: lift }, { resourceId: mechanic }],
      branch: "merkez",
      note: "Fren",
    });
    expect(entry).toMatchObject({
      ownerId: "wo-1",
      overrideReason: null,
      version: 1,
    });
    expect(
      refusal(() =>
        service.plan.save({
          ownerType: "workorder.work_order",
          ownerId: "wo-2",
          startsAt: "2026-11-16T11:00",
          endsAt: "2026-11-16T13:00",
          resources: [{ resourceId: lift }],
        })
      ).code
    ).toBe("CONFLICT");
    const forced = service.plan.save(
      {
        ownerType: "workorder.work_order",
        ownerId: "wo-2",
        startsAt: "2026-11-16T11:00",
        endsAt: "2026-11-16T13:00",
        resources: [{ resourceId: lift }],
      },
      { override: { reason: "Acil" } }
    );
    expect(forced.overrideReason).toBe("Acil");
    const moved = service.plan.save({
      ...entry,
      id: entry.id,
      version: entry.version,
      endsAt: "2026-11-16T10:30",
    });
    expect(moved.endsAt).toBe("2026-11-16T10:30");
    expect(service.plan.check({ ...moved, id: moved.id })).toEqual([]);
    expect(
      service.plan
        .list({ ownerType: "workorder.work_order", ownerId: "wo-1" })
        .map((e) => e.id)
    ).toEqual([entry.id]);
    expect(
      service.plan.list({
        resourceId: lift,
        from: "2026-11-16",
        to: "2026-11-16",
      })
    ).toHaveLength(2);
    expect(service.plan.list()).toHaveLength(2);
    service.plan.remove(forced.id, forced.version);
    expect(service.plan.list({ resourceId: lift })).toHaveLength(1);
    expect(refusal(() => service.plan.get(forced.id)).message).toBe(
      "Plan kaydı bulunamadı."
    );
    expect(
      refusal(() =>
        service.plan.check({
          ownerType: "",
          ownerId: "",
          startsAt: "x",
          endsAt: "y",
          resources: [],
        })
      ).fields.map((f) => f.field)
    ).toEqual(["ownerType", "ownerId", "startsAt", "endsAt", "resources"]);
  });

  test("the board, occupancy and the rebuild after a sync package", () => {
    const { service, resource, db, counts } = setup();
    service.calendar.save({ name: "Firma", hours: WEEK });
    const lift = resource("Lift", "lift", { branch: "merkez" });
    const other = resource("Lift 2", "lift");
    counts.set("m", 4);
    const machines = resource("Aletler", "countable", {
      subjectType: "asset.countable",
      subjectId: "m",
    });
    service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
      startsAt: "2026-11-16T09:00",
      endsAt: "2026-11-16T11:00",
      resources: [{ resourceId: lift }],
    });
    service.appointments.save({
      startsAt: "2026-11-16T13:00",
      endsAt: "2026-11-16T14:00",
      resources: [{ resourceId: lift }],
      title: "Randevu",
    });
    service.sessions.save({
      kind: "group_lesson",
      startsAt: "2026-11-16T10:00",
      durationMin: 60,
      resources: [{ resourceId: machines, quantity: 3 }],
      groupName: "Sabah",
    });
    service.sessions.save({
      kind: "private",
      startsAt: "2026-11-16T10:30",
      durationMin: 60,
      resources: [{ resourceId: machines, quantity: 1 }],
    });
    const cancelled = service.appointments.save({
      startsAt: "2026-11-16T15:00",
      endsAt: "2026-11-16T16:00",
      resources: [{ resourceId: other }],
    });
    service.appointments.cancel(cancelled.id, "Gelmedi");

    const board = service.plan.board({ from: "2026-11-16", to: "2026-11-16" });
    expect(board.resources).toHaveLength(3);
    expect(board.items.map((i) => [i.ownerType, i.status])).toEqual([
      ["scheduling.plan", "planned"],
      ["scheduling.session", "planned"],
      ["scheduling.session", "planned"],
      ["scheduling.appointment", "booked"],
    ]);
    expect(
      service.plan.board({
        from: "2026-11-16",
        to: "2026-11-16",
        branch: "merkez",
      }).items
    ).toHaveLength(2);
    expect(
      service.plan.board({
        from: "2026-11-16",
        to: "2026-11-16",
        resourceIds: [machines],
        kind: "countable",
      }).items
    ).toHaveLength(2);

    expect(
      service.occupancy({
        resource: lift,
        from: "2026-11-16",
        to: "2026-11-16",
      })
    ).toMatchObject({
      bookedMin: 180,
      openMin: 540,
      peak: 1,
      capacity: 1,
    });
    expect(
      service.occupancy({
        resource: machines,
        from: "2026-11-16T10:00",
        to: "2026-11-16T11:00",
      })
    ).toMatchObject({
      bookedMin: 3 * 60 + 30,
      openMin: 60,
      peak: 4,
      capacity: 4,
    });
    expect(
      service.occupancy({
        resource: lift,
        from: "2026-11-16T17:00",
        to: "2026-11-17T10:00",
      }).openMin
    ).toBe(120);

    // A sync package wrote the records but no holdings: the rebuild makes them again, the same.
    const before = db
      .prepare(
        "SELECT * FROM scheduling_allocation ORDER BY owner_id, resource_id"
      )
      .all();
    db.exec("DELETE FROM scheduling_allocation");
    expect(service.rebuild()).toEqual({ allocations: 4 });
    expect(
      db
        .prepare(
          "SELECT * FROM scheduling_allocation ORDER BY owner_id, resource_id"
        )
        .all()
    ).toEqual(before);
  });

  test("an engine context: its data context and its event bus", () => {
    const { data } = setup();
    const emitted: unknown[] = [];
    const service = createSchedulingService({
      data,
      events: { emit: (event) => emitted.push(event) },
    });
    const r = service.resources.save({ kind: "person", name: "Kişi" });
    service.appointments.save({
      startsAt: "2026-11-16T09:00",
      endsAt: "2026-11-16T10:00",
      resources: [{ resourceId: r.id }],
    });
    expect(emitted).toHaveLength(1);
    const quiet = createSchedulingService({ data });
    quiet.appointments.save({
      startsAt: "2026-11-16T11:00",
      endsAt: "2026-11-16T12:00",
      resources: [{ resourceId: r.id }],
    });
  });
});

describe("speed of the calendar board", () => {
  test("20 resources and 200 jobs within 500 ms; 500 lessons within 300 ms", () => {
    const { service, resource } = setup();
    const lifts = Array.from({ length: 20 }, (_, index) =>
      resource(`Kaynak ${String(index)}`, "lift")
    );
    for (let index = 0; index < 200; index += 1) {
      const day = 16 + (index % 5);
      const hour = 8 + Math.floor(index / 100);
      service.plan.save({
        ownerType: "workorder.work_order",
        ownerId: `wo-${String(index)}`,
        startsAt: `2026-11-${String(day)}T${String(hour).padStart(2, "0")}:00`,
        endsAt: `2026-11-${String(day)}T${String(hour).padStart(2, "0")}:45`,
        resources: [
          { resourceId: lifts[Math.floor(index / 5) % 20] as string },
        ],
      });
    }
    let started = performance.now();
    const week = service.plan.board({ from: "2026-11-16", to: "2026-11-22" });
    expect(performance.now() - started).toBeLessThan(500);
    expect([week.resources.length, week.items.length]).toEqual([20, 200]);

    const rooms = Array.from({ length: 10 }, (_, index) =>
      resource(`Derslik ${String(index)}`, "object", { kind: "object" })
    );
    for (let index = 0; index < 500; index += 1)
      service.sessions.save(
        {
          kind: "group_lesson",
          startsAt: `2026-11-${String(23 + (index % 5))}T${String(8 + Math.floor((index % 50) / 10)).padStart(2, "0")}:00`,
          durationMin: 50,
          resources: [{ resourceId: rooms[index % 10] as string }],
        },
        { override: { reason: "yük" } }
      );
    started = performance.now();
    const lessons = service.plan.board({
      from: "2026-11-23",
      to: "2026-11-29",
      kind: "object",
    });
    expect(performance.now() - started).toBeLessThan(300);
    expect(lessons.items).toHaveLength(500);
  });
});
