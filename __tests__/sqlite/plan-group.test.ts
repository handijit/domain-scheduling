import { describe, expect, test } from "vitest";

import type { PlanInput } from "../../lib/index";
import { prepWithinGroup, validatePlanGroupInput } from "../../lib/index";
import { asSchedulingClient } from "../../lib/testing";
import { refusal, setup, WEEK } from "../support/scheduling";

// The steps of one appointment written together: all or none, never against the entries they
// replace, with waiting steps and preparation.

const DAY = "2026-11-16";
const GROUP = { type: "salon.appointment", id: "a-1" };

const step = (
  id: string,
  start: string,
  end: string,
  ...resources: PlanInput["resources"]
): PlanInput => ({
  ownerType: "salon.appointment_step",
  ownerId: id,
  startsAt: `${DAY}T${start}`,
  endsAt: `${DAY}T${end}`,
  resources,
});

const salon = (options: Parameters<typeof setup>[0] = {}) => {
  const world = setup({ resources: { chair: {} }, ...options });
  const master = world.resource("Usta");
  const assistant = world.resource("Asistan");
  const chair = world.resource("Koltuk", "chair");
  /** Colour: applied, left to work (the chair only), washed, dried. */
  const colour = (shift = 0): PlanInput[] => {
    const at = (minutes: number): string => {
      const total = 10 * 60 + shift + minutes;
      return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
    };
    return [
      step("s1", at(0), at(40), { resourceId: master }, { resourceId: chair }),
      step("s2", at(40), at(75), { resourceId: chair }),
      step(
        "s3",
        at(75),
        at(85),
        { resourceId: assistant },
        { resourceId: chair }
      ),
      step(
        "s4",
        at(85),
        at(105),
        { resourceId: master },
        { resourceId: chair }
      ),
    ];
  };
  const holdings = () =>
    world.db
      .prepare(
        "SELECT owner_id, resource_id, starts_at, ends_at, prep_min FROM scheduling_allocation ORDER BY owner_id, resource_id"
      )
      .all();
  return { ...world, master, assistant, chair, colour, holdings };
};

describe("a group of plan entries", () => {
  test("the steps are written together; the wait frees the master and keeps the chair", () => {
    const { service, master, chair, colour } = salon();
    const entries = service.plan.saveGroup({ group: GROUP, entries: colour() });
    expect(entries.map((entry) => entry.ownerId)).toEqual([
      "s1",
      "s2",
      "s3",
      "s4",
    ]);
    expect(entries[0]).toMatchObject({
      groupType: "salon.appointment",
      groupId: "a-1",
      version: 1,
      overrideReason: null,
    });
    const during = { startsAt: `${DAY}T10:40`, endsAt: `${DAY}T11:15` };
    const other = {
      ownerType: "salon.appointment_step",
      ownerId: "other",
      ...during,
    };
    expect(
      service.plan.check({ ...other, resources: [{ resourceId: chair }] })
    ).toHaveLength(1);
    expect(
      service.plan.save({ ...other, resources: [{ resourceId: master }] })
        .groupId
    ).toBeNull();
    expect(
      service.plan
        .list({ groupType: GROUP.type, groupId: GROUP.id })
        .map((entry) => entry.id)
    ).toEqual(entries.map((entry) => entry.id));
  });

  test("moved over its own old times: same entries, no conflict with itself", () => {
    const { service, colour, db } = salon();
    const before = service.plan.saveGroup({ group: GROUP, entries: colour() });
    const after = service.plan.saveGroup({
      group: GROUP,
      entries: colour(20),
    });
    expect(after.map((entry) => entry.id)).toEqual(
      before.map((entry) => entry.id)
    );
    expect(after.map((entry) => entry.version)).toEqual([2, 2, 2, 2]);
    expect(after[0]?.startsAt).toBe(`${DAY}T10:20`);
    const kept = db
      .prepare(
        "SELECT * FROM scheduling_allocation ORDER BY owner_id, resource_id"
      )
      .all();
    service.rebuild();
    expect(
      db
        .prepare(
          "SELECT * FROM scheduling_allocation ORDER BY owner_id, resource_id"
        )
        .all()
    ).toEqual(kept);
  });

  test("one step in the way refuses them all, and nothing changes", () => {
    const { service, master, colour, holdings } = salon();
    service.plan.saveGroup({ group: GROUP, entries: colour() });
    service.plan.save({
      ...step("x", "12:30", "13:00", { resourceId: master }),
      title: "Fön",
    });
    const before = [service.plan.list(), holdings()];
    const error = refusal(() =>
      service.plan.saveGroup({ group: GROUP, entries: colour(75) })
    );
    expect(error.code).toBe("CONFLICT");
    expect(error.details?.conflicts).toMatchObject([
      { kind: "overlap", startsAt: `${DAY}T12:40`, item: { title: "Fön" } },
    ]);
    expect([service.plan.list(), holdings()]).toEqual(before);

    const forced = service.plan.saveGroup(
      { group: GROUP, entries: colour(75) },
      { override: { reason: "Müşteri bekler" } }
    );
    expect(forced.map((entry) => entry.overrideReason)).toEqual([
      null,
      null,
      null,
      "Müşteri bekler",
    ]);
  });

  test("a write that fails halfway leaves the group as it was", () => {
    let calls = 0;
    const { service, colour, holdings } = salon({
      writeGuard: () => ((calls += 1) === 7 ? "Dönem kapalı." : null),
    });
    service.plan.saveGroup({ group: GROUP, entries: colour() });
    const before = [service.plan.list(), holdings()];
    expect(
      refusal(() =>
        service.plan.saveGroup({ group: GROUP, entries: colour(10) })
      ).code
    ).toBe("PERIOD_LOCKED");
    expect([service.plan.list(), holdings()]).toEqual(before);
  });

  test("two steps of one group on one resource at once meet each other", () => {
    const { service, master } = salon();
    const error = refusal(() =>
      service.plan.saveGroup({
        group: GROUP,
        entries: [
          step("s1", "10:00", "10:30", { resourceId: master }),
          step("s2", "10:20", "10:50", { resourceId: master }),
        ],
      })
    );
    expect(error.details?.conflicts).toHaveLength(1);
  });

  test("entries by id, by owner, new, gone, and an entry taken into the group", () => {
    const { service, master, chair, holdings } = salon();
    const alone = service.plan.save(
      step("s1", "09:00", "09:30", { resourceId: master })
    );
    const first = service.plan.saveGroup({
      group: GROUP,
      entries: [
        { ...alone, id: alone.id, version: alone.version },
        step("s2", "09:30", "10:00", { resourceId: chair }),
        // The same owner twice: matched in their order.
        step("s2", "10:00", "10:30", { resourceId: chair }),
      ],
    });
    expect(first[0]).toMatchObject({ id: alone.id, groupId: "a-1" });
    const second = service.plan.saveGroup({
      group: GROUP,
      entries: [
        step("s2", "09:00", "09:30"),
        { ...step("s9", "09:30", "10:00"), id: first[2]?.id, version: 1 },
      ] as PlanInput[],
    });
    expect(second.map((entry) => entry.id)).toEqual([
      first[1]?.id,
      first[2]?.id,
    ]);
    // Entries without a resource stay in the plan and hold nothing.
    expect(holdings()).toEqual([]);
    expect(service.plan.list()).toHaveLength(2);

    const changed = service.plan.save({
      ...(second[0] as PlanInput),
      resources: [{ resourceId: chair }],
    });
    expect(changed.groupId).toBe("a-1");
    expect(service.plan.check({ ...changed })).toEqual([]);
    expect(service.plan.check({ ...changed, id: "none" })).toHaveLength(1);

    const refused = (id: string, version: number) =>
      refusal(() =>
        service.plan.saveGroup({
          group: { ...GROUP, id: "a-2" },
          entries: [{ ...step("s1", "15:00", "15:30"), id, version }],
        })
      );
    expect(refused(changed.id, changed.version).fields).toMatchObject([
      { field: "entries.0.id" },
    ]);
    expect(refused("none", 1).code).toBe("NOT_FOUND");
    expect(() =>
      service.plan.saveGroup({
        group: GROUP,
        entries: [{ ...changed, id: changed.id, version: 1 }],
      })
    ).toThrow();

    expect(service.plan.saveGroup({ group: GROUP, entries: [] })).toEqual([]);
    expect(service.plan.list()).toEqual([]);
  });

  test("a sector constraint is told the group", () => {
    const seen: unknown[] = [];
    const { service, master } = salon({
      constraints: {
        phototype: ({ groupType, groupId }) => {
          seen.push([groupType, groupId]);
        },
      },
    });
    service.plan.saveGroup({
      group: GROUP,
      entries: [step("s1", "10:00", "10:30", { resourceId: master })],
    });
    service.plan.save(step("x", "11:00", "11:30", { resourceId: master }));
    expect(seen).toEqual([
      ["salon.appointment", "a-1"],
      [null, null],
    ]);
  });

  test("what a group's input must hold", () => {
    expect(
      Object.keys(
        validatePlanGroupInput({
          group: { type: "salon.appointment", id: "" },
          entries: [
            null as never,
            { ...step("s1", "10:00", "10:30"), id: "e" },
            { ...step("s1", "10:00", "09:30"), id: "e" },
          ],
        })
      )
    ).toEqual([
      "group",
      "entries.0.ownerType",
      "entries.0.ownerId",
      "entries.0.startsAt",
      "entries.0.endsAt",
      "entries.0.resources",
      "entries.2.endsAt",
      "entries.2.id",
    ]);
    expect(
      Object.keys(
        validatePlanGroupInput({ group: null as never, entries: 1 as never })
      )
    ).toEqual(["group", "entries"]);
    expect(
      validatePlanGroupInput({
        group: GROUP,
        entries: Array.from({ length: 101 }, () => step("s", "10:00", "11:00")),
      })
    ).toEqual({ entries: "En çok 100 adım kaydedilebilir." });
  });

  test("across the bridge", async () => {
    const { service, colour } = salon();
    const client = asSchedulingClient(service);
    await expect(
      client.plan.saveGroup({ group: GROUP, entries: colour() })
    ).resolves.toHaveLength(4);
    await expect(
      asSchedulingClient(service, { readOnly: () => true }).plan.saveGroup({
        group: GROUP,
        entries: [],
      })
    ).rejects.toThrow();
    await expect(
      asSchedulingClient(service, { readOnly: () => true }).slots.suggest({
        steps: [{ minutes: 30, needs: [{ kind: "person" }] }],
        from: DAY,
        to: DAY,
        limit: 1,
      })
    ).resolves.toHaveLength(1);
  });
});

describe("preparation", () => {
  test("keeps the resource from others after the record, on every kind of record", () => {
    const { service, resource } = salon();
    const room = resource("Kabin", "object");
    const held = [{ resourceId: room, prepMin: 10 }];
    const appointment = service.appointments.save({
      startsAt: `${DAY}T10:00`,
      endsAt: `${DAY}T10:30`,
      resources: held,
    });
    expect(appointment.resources).toEqual([
      { resourceId: room, quantity: 1, prepMin: 10 },
    ]);
    expect(
      service.plan.board({ from: DAY, to: DAY, resourceIds: [room] }).items
    ).toMatchObject([{ endsAt: `${DAY}T10:40`, prepMin: 10 }]);
    const at = (start: string, end: string) =>
      service.plan.check(step("x", start, end, { resourceId: room }));
    expect(at("10:35", "11:00")).toHaveLength(1);
    expect(at("10:40", "11:00")).toEqual([]);
    // Its own preparation may not run into the next record either.
    expect(
      service.plan.check(step("x", "09:30", "09:55", ...held))
    ).toHaveLength(1);
    expect(
      service.resources.candidates({
        startsAt: `${DAY}T09:30`,
        endsAt: `${DAY}T09:55`,
        resourceIds: [room],
        prepMin: 10,
      })
    ).toEqual([]);
    expect(
      service.resources.candidates({
        startsAt: `${DAY}T09:30`,
        endsAt: `${DAY}T09:55`,
        resourceIds: [room],
      })
    ).toHaveLength(1);
    expect(
      refusal(() =>
        service.plan.check(
          step("x", "12:00", "13:00", { resourceId: room, prepMin: -1 })
        )
      ).fields.map((field) => field.field)
    ).toEqual(["resources"]);
    service.sessions.save({
      kind: "group",
      startsAt: `${DAY}T14:00`,
      durationMin: 60,
      resources: held,
    });
    expect(at("15:05", "15:30")).toHaveLength(1);
    // A series whose next lesson starts inside the preparation of the one before.
    expect(
      service.sessions
        .previewSeries({
          kind: "group",
          durationMin: 1435,
          resources: held,
          rule: {
            schema: 1,
            frequency: "daily",
            start: "2026-12-01",
            time: "08:00",
            end: { count: 2 },
          },
        })
        .map((each) => each.conflicts.length)
    ).toEqual([0, 1]);
  });

  test("may run past closing time", () => {
    const { service, resource } = salon();
    service.calendar.save({ name: "Salon", hours: WEEK });
    const room = resource("Kabin", "object");
    expect(
      service.plan.check(
        step("x", "17:30", "18:00", { resourceId: room, prepMin: 15 })
      )
    ).toEqual([]);
  });

  test("a group prepares a resource once, after its last step there", () => {
    const { service, chair, resource } = salon();
    const room = resource("Kabin", "object");
    const use = { resourceId: room, prepMin: 15 };
    const entries = service.plan.saveGroup({
      group: GROUP,
      entries: [
        step("s1", "10:00", "10:20", use),
        step("s2", "10:20", "10:30", use),
        step("s3", "10:30", "10:40", { resourceId: chair }),
        step("s4", "10:40", "11:00", use),
      ],
    });
    expect(entries.map((entry) => entry.resources[0]?.prepMin ?? 0)).toEqual([
      0, 10, 0, 15,
    ]);
    expect(
      prepWithinGroup([
        step("a", "10:00", "10:30", use),
        step("b", "10:15", "10:45", use),
      ]).map((entry) => entry.resources[0]?.prepMin)
    ).toEqual([0, 15]);
  });
});

describe("an appointment without resources", () => {
  test("is kept with its times; its steps hold the resources", () => {
    const { service, colour, holdings } = salon();
    const appointment = service.appointments.save({
      startsAt: `${DAY}T10:00`,
      endsAt: `${DAY}T11:45`,
      resources: [],
      heldByPlan: true,
      accountId: "c-1",
    });
    expect(appointment.resources).toEqual([]);
    expect(holdings()).toEqual([]);
    service.plan.saveGroup({
      group: { type: "scheduling.appointment", id: appointment.id },
      entries: colour(),
    });
    expect(
      service.appointments.check({ ...appointment, heldByPlan: true })
    ).toEqual([]);
    // Guard: programs that book people directly rely on this refusal.
    expect(
      refusal(() => service.appointments.check({ ...appointment })).fields
    ).toMatchObject([{ field: "resources" }]);
    expect(
      service.appointments.setStatus(
        appointment.id,
        appointment.version,
        "arrived"
      ).status
    ).toBe("arrived");
    expect(service.appointments.list({ accountId: "c-1" })).toHaveLength(1);
  });

  test("a plan entry by itself still names a resource", () => {
    const { service } = salon();
    expect(
      refusal(() => service.plan.save(step("x", "10:00", "11:00"))).fields
    ).toMatchObject([{ field: "resources" }]);
  });
});
