import { describe, expect, test } from "vitest";

import { createSchedulingService } from "../../lib/sqlite";
import { refusal, setup } from "../support/scheduling";

// Resources and their kinds, and Oto Servis V15: the first lift to come free.

describe("resources", () => {
  test("the four kinds, skills, status, a subject checked by the kind's resolver, the lists", () => {
    const { service, counts, resource } = setup();
    const lift = service.resources.save({
      kind: "lift",
      name: " Lift 1 ",
      code: " L1 ",
      skills: ["ağır", "ağır", " hafif "],
      attributes: { type: "makasli", loadKg: 3000 },
      sortOrder: 2,
      branch: "merkez",
      region: "kadikoy",
      dailyCapacityMin: 480,
      note: "Kuzey duvar",
    });
    expect(lift).toMatchObject({
      name: "Lift 1",
      code: "L1",
      skills: ["ağır", "hafif"],
      status: "in_service",
      attributes: { type: "makasli", loadKg: 3000 },
      subjectType: null,
      calendarId: null,
    });
    resource("Usta Hasan", "person", {
      skills: ["mekanik", "elektrik"],
      subjectType: "employee.staff",
      subjectId: "c-1",
    });
    resource("Usta Ali", "person", { skills: ["mekanik"], status: "broken" });
    counts.set("lanes", 4);
    resource("Kulvarlar", "countable", {
      subjectType: "asset.countable",
      subjectId: "lanes",
    });
    expect(
      refusal(() =>
        resource("Kayıp", "countable", {
          subjectType: "asset.countable",
          subjectId: "none",
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        resource("Yanlış", "countable", {
          subjectType: "asset.object",
          subjectId: "lanes",
        })
      ).fields
    ).toEqual([{ field: "subjectType", message: "Geçerli bir değer seçin." }]);
    expect(refusal(() => resource("Bilinmez", "station")).message).toBe(
      "“station” kaynak türü tanımlı değil."
    );
    expect(
      refusal(() =>
        resource("Takvimsiz", "lift", {
          calendarId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71",
        })
      ).message
    ).toBe("Çalışma takvimi bulunamadı.");

    expect(service.resources.list().map((r) => r.name)).toEqual([
      "Kulvarlar",
      "Usta Ali",
      "Usta Hasan",
      "Lift 1",
    ]);
    expect(
      service.resources
        .list({ kind: "person", skills: ["mekanik"], status: "in_service" })
        .map((r) => r.name)
    ).toEqual(["Usta Hasan"]);
    expect(service.resources.list({ search: "usta" })).toHaveLength(2);
    expect(service.resources.list({ search: " " })).toHaveLength(4);
    expect(
      service.resources.list({ branch: "merkez" }).map((r) => r.id)
    ).toEqual([lift.id]);
    expect(service.resources.list({ branch: null })).toHaveLength(3);

    const changed = service.resources.save({
      ...lift,
      id: lift.id,
      version: lift.version,
      status: "broken",
    });
    expect(changed).toMatchObject({ status: "broken", version: 2 });
    const removed = service.resources.remove(lift.id, changed.version);
    expect(removed.id).toBe(lift.id);
    expect(refusal(() => service.resources.get(lift.id)).message).toBe(
      "Kaynak bulunamadı."
    );
    expect(refusal(() => service.resources.remove(lift.id, 3)).code).toBe(
      "NOT_FOUND"
    );
    expect(
      refusal(() =>
        service.resources.save({ kind: "Bay!", name: "" })
      ).fields.map((f) => f.field)
    ).toEqual(["kind", "name"]);
  });

  test("an engine registers its own kinds; a countable kind without a count reader is refused", () => {
    const { data } = setup();
    const service = createSchedulingService(data);
    expect(
      refusal(() => service.resources.save({ kind: "countable", name: "Alet" }))
        .message
    ).toBe(
      "“countable” türündeki kaynağın adedini okuyacak bağlantı kurulmamış."
    );
    service.resources.register("countable", {});
    const tools = service.resources.save({ kind: "countable", name: "Alet" });
    expect(
      refusal(() =>
        service.appointments.check({
          startsAt: "2026-11-20T10:00",
          endsAt: "2026-11-20T11:00",
          resources: [{ resourceId: tools.id }],
        })
      ).code
    ).toBe("INVALID");
    service.resources.register("station", {
      resolve: () => ({ name: "İstasyon" }),
      capacity: () => 2.7,
    });
    const station = service.resources.save({
      kind: "station",
      name: "Yıkama",
      subjectType: "asset.object",
      subjectId: "s-1",
    });
    expect(
      service.occupancy({
        resource: station.id,
        from: "2026-11-20",
        to: "2026-11-20",
      }).capacity
    ).toBe(2);
    expect(() => service.resources.register("Bad Kind", {})).toThrow(TypeError);
    expect(() => service.resources.register("ok", null as never)).toThrow(
      TypeError
    );
  });

  test("V15: three lifts, two busy until 14:00 and 15:30: the free one first; all busy: the one free at 14:00", () => {
    const { service, resource } = setup();
    const lifts = ["Lift 1", "Lift 2", "Lift 3"].map((name, index) =>
      resource(name, "lift", { sortOrder: index })
    );
    const [one, two, three] = lifts as [string, string, string];
    service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
      title: "34 ABC 123",
      startsAt: "2026-11-16T09:00",
      endsAt: "2026-11-16T14:00",
      resources: [{ resourceId: one }],
    });
    service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-2",
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T15:30",
      resources: [{ resourceId: two }],
    });
    const atEleven = service.resources.firstFree({
      at: "2026-11-16T11:00",
      kind: "lift",
    });
    expect(atEleven.map((f) => [f.resource.id, f.freeAt, f.busyUntil])).toEqual(
      [
        [three, "2026-11-16T11:00", null],
        [one, "2026-11-16T14:00", "2026-11-16T14:00"],
        [two, "2026-11-16T15:30", "2026-11-16T15:30"],
      ]
    );
    service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-3",
      startsAt: "2026-11-16T08:00",
      endsAt: "2026-11-16T17:00",
      resources: [{ resourceId: three }],
    });
    expect(
      service.resources.firstFree({ at: "2026-11-16T11:00", kind: "lift" })[0]
        ?.resource.id
    ).toBe(one);
    // A broken lift is left out by default; the engine's filter may take it back.
    const broken = service.resources.get(one);
    service.resources.save({
      ...broken,
      id: one,
      version: broken.version,
      status: "broken",
    });
    expect(
      service.resources.firstFree({ at: "2026-11-16T11:00", kind: "lift" })[0]
        ?.resource.id
    ).toBe(two);
    expect(
      service.resources.firstFree({
        at: "2026-11-16T11:00",
        kind: "lift",
        filter: () => true,
        durationMin: 60,
      })[0]?.resource.id
    ).toBe(one);
    expect(
      service.resources.firstFree({ at: "2026-11-16T11:00", skills: ["yok"] })
    ).toEqual([]);
    expect(
      service.resources.firstFree({ at: "2026-11-16T11:00", branch: "x" })
    ).toEqual([]);
    expect(
      refusal(() => service.resources.firstFree({ at: "11:00" })).code
    ).toBe("INVALID");
  });

  test("a countable resource comes free when enough units do; one never big enough is left out", () => {
    const { service, counts, resource } = setup({ statusFilter: () => true });
    counts.set("machines", 3);
    const machines = resource("Aletler", "countable", {
      subjectType: "asset.countable",
      subjectId: "machines",
    });
    service.sessions.save({
      kind: "group_lesson",
      startsAt: "2026-11-16T10:00",
      durationMin: 60,
      resources: [{ resourceId: machines, quantity: 2 }],
    });
    expect(
      service.resources.firstFree({ at: "2026-11-16T10:00", quantity: 1 })[0]
        ?.freeAt
    ).toBe("2026-11-16T10:00");
    expect(
      service.resources.firstFree({ at: "2026-11-16T10:00", quantity: 2 })[0]
        ?.freeAt
    ).toBe("2026-11-16T11:00");
    expect(
      service.resources.firstFree({ at: "2026-11-16T10:00", quantity: 4 })
    ).toEqual([]);
  });
});
