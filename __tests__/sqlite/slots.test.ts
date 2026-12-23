import { describe, expect, test } from "vitest";

import type {
  Resource,
  SchedulingApi,
  SlotQuery,
  SlotStep,
  SlotSuggestion,
} from "../../lib/index";
import { addMinutes } from "../../lib/index";
import { refusal, setup, WEEK } from "../support/scheduling";

// Suggested times over the service's own records: calendars, leaves, holdings, constraints.

const DAY = "2026-11-16";
const GROUP = { type: "salon.appointment", id: "a-1" };

/** A suggestion's steps as the group of entries a booking writes. */
const entriesOf = (slot: SlotSuggestion) =>
  slot.steps.map((step, index) => ({
    ownerType: "salon.appointment_step",
    ownerId: String(index),
    ...step,
  }));

describe("slots.suggest", () => {
  test("laser: a specialist, the device's room and a device that suits the phototype", () => {
    // The engine's rule: a device lists the phototypes it takes.
    const world = setup({
      constraints: {
        phototype: ({ groupId, resources }) =>
          resources
            .filter(({ resource }) => {
              const types = resource.attributes.phototypes as
                number[] | undefined;
              return types !== undefined && !types.includes(Number(groupId));
            })
            .map(({ resource }) => ({
              resourceId: resource.id,
              reason: "Fototipe uygun değil.",
            })),
      },
    });
    const { service, resource } = world;
    service.calendar.save({ name: "Salon", hours: WEEK });
    const skills = ["lazer"];
    const away = resource("Ayşe", "person", { skills });
    const elif = resource("Elif", "person", { skills });
    const zeynep = resource("Zeynep", "person", { skills });
    resource("Can", "person");
    resource("Bozuk", "object", { skills, status: "broken" });
    const light = resource("Alex", "object", {
      skills,
      attributes: { phototypes: [1, 2, 3] },
    });
    const dark = resource("Nd:YAG", "object", {
      skills,
      attributes: { phototypes: [4, 5, 6] },
    });
    service.availability.markAway({ resourceId: away, from: DAY, to: DAY });
    const query: SlotQuery = {
      steps: [
        {
          minutes: 45,
          needs: [
            { kind: "person", skills },
            { kind: "object", skills, prepMin: 10 },
          ],
        },
      ],
      from: DAY,
      to: "2026-11-20",
      preferred: [zeynep],
      record: { groupType: "salon.client_phototype", groupId: "4" },
    };
    const slots = service.slots.suggest(query);
    expect(slots).toHaveLength(10);
    expect(slots[0]?.startsAt).toBe(`${DAY}T09:00`);
    for (const { preferred, steps } of slots) {
      expect(preferred).toBe(true);
      expect(steps[0]?.resources).toEqual([
        { resourceId: zeynep, quantity: 1 },
        { resourceId: dark, quantity: 1, prepMin: 10 },
      ]);
    }
    const [other] = service.slots.suggest({
      ...query,
      preferred: [],
      limit: 1,
      record: { groupId: "2" },
    });
    expect(other?.steps[0]?.resources.map((use) => use.resourceId)).toEqual([
      elif,
      light,
    ]);
  });

  test("moving a booking: its own entries and record do not count", () => {
    const { service, resource } = setup();
    const master = resource("Usta");
    const steps: SlotStep[] = [
      { minutes: 60, needs: [{ resourceIds: [master] }] },
    ];
    const query: SlotQuery = {
      steps,
      from: `${DAY}T10:00`,
      to: `${DAY}T11:00`,
    };
    const [slot] = service.slots.suggest(query) as [SlotSuggestion];
    service.plan.saveGroup({ group: GROUP, entries: entriesOf(slot) });
    expect(service.slots.suggest(query)).toEqual([]);
    expect(service.slots.suggest({ ...query, group: GROUP })).toEqual([slot]);
    const [entry] = service.plan.list();
    expect(
      service.slots.suggest({
        ...query,
        owner: { type: "scheduling.plan", id: entry?.id as string },
      })
    ).toEqual([slot]);
    expect(
      refusal(() => service.slots.suggest({ ...query, steps: [] })).fields
    ).toMatchObject([{ field: "steps" }]);
  });

  test("a constraint sees the group being moved, or nothing", () => {
    const seen: unknown[] = [];
    const { service, resource } = setup({
      constraints: {
        watch: ({ record, id, groupType, groupId }) => {
          seen.push([record, id, groupType, groupId]);
        },
      },
    });
    resource("Usta", "person", { branch: "merkez" });
    const query: SlotQuery = {
      steps: [{ minutes: 60, needs: [{ kind: "person" }] }],
      from: DAY,
      to: DAY,
      limit: 1,
      branch: "merkez",
      gridMin: 60,
    };
    service.slots.suggest({ ...query, group: GROUP });
    service.slots.suggest({ ...query, owner: { type: "t", id: "o-1" } });
    expect(seen).toEqual([
      ["candidate", null, "salon.appointment", "a-1"],
      ["candidate", "o-1", null, null],
    ]);
    expect(service.slots.suggest({ ...query, branch: "başka" })).toEqual([]);
  });

  test("a cage open day and night takes a stay of nights the clinic is closed", () => {
    const { service, resource } = setup();
    service.calendar.save({ name: "Klinik", hours: WEEK });
    const always = [{ start: "00:00", end: "00:00" }];
    const hours = Object.fromEntries(
      ["1", "2", "3", "4", "5", "6", "7"].map((day) => [day, always])
    );
    const own = service.calendar.save({
      name: "Kafes",
      forResources: true,
      observeHolidays: false,
      hours,
    });
    expect(own).toMatchObject({ forResources: true, branch: null });
    expect(service.calendar.get(own.id).forResources).toBe(true);
    const second = service.calendar.save({
      name: "Kafes 2",
      forResources: true,
      hours,
    });
    expect(
      service.calendar.save({ ...own, name: "Pet otel" }).forResources
    ).toBe(true);
    expect(service.calendar.save({ ...second, note: "Yedek" }).note).toBe(
      "Yedek"
    );
    expect(
      refusal(() =>
        service.calendar.save({
          name: "Kafes",
          forResources: true,
          branch: "merkez",
          hours,
        })
      ).fields
    ).toMatchObject([{ field: "branch" }]);
    // The company's calendar is still the one a resource without its own keeps.
    expect(
      service.calendar.days({ from: "2026-11-15", to: "2026-11-15" })[0]?.hours
    ).toEqual([]);

    const cage = resource("Kafes 1", "object", { calendarId: own.id });
    const vet = resource("Hekim");
    // Saturday to Tuesday, over a closed Sunday.
    const stay = {
      startsAt: "2026-11-14T17:00",
      endsAt: "2026-11-17T10:00",
      resources: [{ resourceId: cage, prepMin: 60 }],
    };
    expect(service.appointments.check(stay)).toEqual([]);
    expect(
      service.appointments.check({ ...stay, resources: [{ resourceId: vet }] })
    ).toMatchObject([{ kind: "closed" }]);
    service.appointments.save(stay);
    const [slot] = service.slots.suggest({
      steps: [{ minutes: 3 * 1440, needs: [{ resourceIds: [cage] }] }],
      from: "2026-11-15",
      to: "2026-11-22",
    });
    expect(slot).toMatchObject({
      startsAt: "2026-11-17T11:00",
      endsAt: "2026-11-20T11:00",
    });
  });
});

/** A small seeded generator, so a failing world can be made again. */
const seeded = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7f_ff_ff_ff;
    return Math.floor((state / 0x80_00_00_00) * below);
  };
};

/** Every start on the grid a check of all the combinations lets through. */
const byHand = (
  service: SchedulingApi,
  query: SlotQuery & { gridMin: number }
): string[] => {
  const resources = service.resources.list();
  const needs = query.steps.flatMap((step, at) =>
    step.needs.map((need) => ({ at, need }))
  );
  const fits = (resource: Resource, need: (typeof needs)[number]["need"]) =>
    (need.resourceIds ?? [resource.id]).includes(resource.id) &&
    (need.kind ?? resource.kind) === resource.kind;
  const found: string[] = [];
  for (let start = 0; start < 1440; start += query.gridMin) {
    const tryFrom = (index: number, chosen: Resource[]): boolean => {
      if (index === needs.length) {
        let at = addMinutes(`${query.from}T00:00`, start);
        const entries = query.steps.map((step, number) => {
          const startsAt = at;
          at = addMinutes(at, step.minutes);
          return {
            ownerType: "t",
            ownerId: String(number),
            startsAt,
            endsAt: at,
            resources: needs.flatMap((each, place) =>
              each.at === number
                ? [
                    {
                      resourceId: (chosen[place] as Resource).id,
                      quantity: each.need.quantity ?? 1,
                      prepMin: each.need.prepMin ?? 0,
                    },
                  ]
                : []
            ),
          };
        });
        if (at > addMinutes(`${query.from}T00:00`, 1440)) return false;
        const group = { type: "t", id: "try" };
        try {
          service.plan.saveGroup({ group, entries });
        } catch {
          return false;
        }
        service.plan.saveGroup({ group, entries: [] });
        return true;
      }
      const { need, at } = needs[index] as (typeof needs)[number];
      return resources.some(
        (resource) =>
          fits(resource, need) &&
          needs
            .slice(0, index)
            .every(
              (other, place) =>
                (other.at !== at || chosen[place]?.id !== resource.id) &&
                (need.as === undefined ||
                  other.need.as !== need.as ||
                  chosen[place]?.id === resource.id)
            ) &&
          tryFrom(index + 1, [...chosen, resource])
      );
    };
    if (tryFrom(0, []))
      found.push(addMinutes(`${query.from}T00:00`, start).slice(11));
  }
  return found;
};

describe("against every combination tried by hand", () => {
  test("random days: the same starting times, each of which can be booked", () => {
    let some = 0;
    for (let seed = 1; seed <= 25; seed += 1) {
      const next = seeded(seed * 7_919);
      const { service, resource, counts } = setup();
      service.calendar.save({ name: "Firma", hours: WEEK });
      counts.set("m", 3);
      const ids = [
        resource("Usta 1"),
        resource("Usta 2"),
        resource("Koltuk 1", "lift"),
        resource("Koltuk 2", "lift"),
        resource("Aletler", "countable", {
          subjectType: "asset.countable",
          subjectId: "m",
        }),
      ];
      for (let index = 0; index < 14; index += 1) {
        const which = next(ids.length);
        const from = 540 + 15 * next(32);
        const startsAt = addMinutes(`${DAY}T00:00`, from);
        try {
          service.plan.save({
            ownerType: "busy",
            ownerId: String(index),
            startsAt,
            endsAt: addMinutes(startsAt, 15 * (1 + next(5))),
            resources: [
              {
                resourceId: ids[which] as string,
                quantity: which === 4 ? 1 + next(2) : 1,
                prepMin: 5 * next(4),
              },
            ],
          });
        } catch {
          // Taken already: the day is as full as it gets there.
        }
      }
      const chair = { kind: "lift", as: "chair", prepMin: 5 * next(4) };
      const query = {
        steps: [
          { minutes: 30, needs: [{ kind: "person", prepMin: 5 }, chair] },
          { minutes: 15 * (1 + next(3)), needs: next(2) === 0 ? [chair] : [] },
          {
            minutes: 30,
            needs: [
              chair,
              next(2) === 0
                ? { kind: "person", prepMin: 5 }
                : { kind: "countable", quantity: 1 + next(3) },
            ],
          },
        ],
        from: DAY,
        to: DAY,
        gridMin: 15,
        limit: 100,
      };
      const slots = service.slots.suggest(query);
      expect(slots.map((slot) => slot.startsAt.slice(11))).toEqual(
        byHand(service, query)
      );
      if (slots.length > 0) some += 1;
      for (const slot of slots) {
        service.plan.saveGroup({ group: GROUP, entries: entriesOf(slot) });
        service.plan.saveGroup({ group: GROUP, entries: [] });
      }
    }
    // The worlds are neither all empty nor all full.
    expect(some).toBeGreaterThan(12);
  }, 60_000);
});

describe("speed of the search", () => {
  test("20 resources, 14 full days, four steps and a constraint within 500 ms", () => {
    const { service, resource, db } = setup({
      constraints: { any: () => [] },
    });
    service.calendar.save({ name: "Salon", hours: WEEK });
    const people = Array.from({ length: 10 }, (_, index) =>
      resource(`Usta ${String(index)}`, "person", { skills: ["boya"] })
    );
    const chairs = Array.from({ length: 10 }, (_, index) =>
      resource(`Koltuk ${String(index)}`, "object")
    );
    // Every day of the two weeks taken but for its last half hour, so the search sees them all.
    const insert = db.prepare(
      "INSERT INTO scheduling_allocation (owner_type, owner_id, resource_id, units, starts_at, ends_at, status) VALUES ('x', ?, ?, 1, ?, ?, 'planned')"
    );
    let count = 0;
    for (const id of [...people, ...chairs])
      for (let day = 0; day < 14; day += 1)
        for (let slot = 0; slot < 17; slot += 1) {
          const startsAt = addMinutes(`${DAY}T09:00`, day * 1440 + slot * 30);
          insert.run(
            String((count += 1)),
            id,
            startsAt,
            addMinutes(startsAt, 25)
          );
        }
    const person = { kind: "person", skills: ["boya"], prepMin: 5 };
    const chair = { kind: "object", as: "chair", prepMin: 5 };
    const started = performance.now();
    const slots = service.slots.suggest({
      steps: [
        { minutes: 40, needs: [person, chair] },
        { minutes: 35, needs: [chair] },
        { minutes: 10, needs: [person, chair] },
        { minutes: 20, needs: [person, chair] },
      ],
      from: DAY,
      to: "2026-11-29",
    });
    expect(performance.now() - started).toBeLessThan(500);
    expect(slots).toEqual([]);
  });
});

describe("a stay of weeks", () => {
  test("is busy on every day of it: the board, the conflicts and the suggested times", () => {
    const { service, resource } = setup();
    service.calendar.save({ name: "Klinik", hours: WEEK });
    const cage = resource("Kafes 1", "object");
    const stay = {
      ownerType: "clinic.stay",
      ownerId: "s-1",
      startsAt: "2026-10-05T10:00",
      endsAt: "2026-11-27T17:00",
      resources: [{ resourceId: cage, quantity: 1 }],
    };
    service.plan.save(stay, { override: { reason: "Kafes gece de dolu" } });
    expect(service.plan.board({ from: DAY, to: DAY }).items).toHaveLength(1);
    const wanted = {
      ownerType: "clinic.stay",
      ownerId: "s-2",
      startsAt: `${DAY}T10:00`,
      endsAt: `${DAY}T11:00`,
      resources: [{ resourceId: cage, quantity: 1 }],
    };
    expect(service.plan.check(wanted)).toHaveLength(1);
    const search = (from: string, to: string) =>
      service.slots.suggest({
        steps: [{ minutes: 60, needs: [{ kind: "object" }] }],
        from,
        to,
      });
    expect(search(DAY, "2026-11-20")).toEqual([]);
    expect(search("2026-11-30", "2026-11-30")).not.toEqual([]);
  });
});
