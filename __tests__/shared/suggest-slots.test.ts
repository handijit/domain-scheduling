import { describe, expect, test } from "vitest";

import type { SlotResource, SlotSearch } from "../../lib/index";
import { suggestSlots, validateSlotQuery } from "../../lib/index";

// The search itself, over open hours and holdings given by hand.

const DAY = "2026-11-16";
const at = (start: string, end: string) => ({
  startsAt: `${DAY}T${start}`,
  endsAt: `${DAY}T${end}`,
});
const resource = (
  id: string,
  extra: Partial<SlotResource> = {}
): SlotResource => ({
  id,
  capacity: 1,
  open: [at("09:00", "12:00")],
  holdings: [],
  ...extra,
});
const search = (extra: Partial<SlotSearch>) =>
  suggestSlots({
    ...at("00:00", "23:00"),
    resources: [resource("a"), resource("b")],
    steps: [{ minutes: 60, needs: [{ candidates: ["a", "b"] }] }],
    ...extra,
  });
const starts = (extra: Partial<SlotSearch>): string[] =>
  search(extra).map((slot) => slot.startsAt.slice(11));

describe("suggestSlots", () => {
  test("ten starting times on a five-minute grid unless told, inside the stretch", () => {
    expect(starts({})).toHaveLength(10);
    expect(starts({ limit: 3 })).toEqual(["09:00", "09:05", "09:10"]);
    expect(starts({ ...at("10:07", "11:30"), gridMin: 15 })).toEqual([
      "10:15",
      "10:30",
    ]);
    expect(starts({ gridMin: 60, limit: 99 })).toEqual([
      "09:00",
      "10:00",
      "11:00",
    ]);
  });

  test("a waiting step frees the person, not the chair; a name keeps one chair", () => {
    const steps = [
      {
        minutes: 30,
        needs: [
          { candidates: ["usta"] },
          { candidates: ["k1", "k2"], as: "chair" },
        ],
      },
      { minutes: 30, needs: [{ candidates: ["k1", "k2"], as: "chair" }] },
      {
        minutes: 30,
        needs: [
          { candidates: ["k1", "k2"], as: "chair" },
          { candidates: ["usta"] },
        ],
      },
    ];
    const [slot] = search({
      steps,
      resources: [
        resource("usta", {
          holdings: [{ ...at("09:30", "10:00"), quantity: 1 }],
        }),
        // Free for the first step only: it cannot serve the visit.
        resource("k1", { open: [at("09:00", "09:30")] }),
        resource("k2"),
      ],
    });
    expect(slot).toEqual({
      ...at("09:00", "10:30"),
      preferred: false,
      steps: [
        {
          ...at("09:00", "09:30"),
          resources: [
            { resourceId: "usta", quantity: 1 },
            { resourceId: "k2", quantity: 1 },
          ],
        },
        {
          ...at("09:30", "10:00"),
          resources: [{ resourceId: "k2", quantity: 1 }],
        },
        {
          ...at("10:00", "10:30"),
          resources: [
            { resourceId: "k2", quantity: 1 },
            { resourceId: "usta", quantity: 1 },
          ],
        },
      ],
    });
    expect(
      search({
        steps,
        resources: [
          resource("usta"),
          resource("k1", { open: [at("09:00", "09:30")] }),
        ],
      })
    ).toEqual([]);
  });

  test("needs of one step take different resources", () => {
    const twice = [
      {
        minutes: 60,
        needs: [{ candidates: ["a", "b"] }, { candidates: ["a", "b"] }],
      },
    ];
    expect(search({ steps: twice, limit: 1 })[0]?.steps[0]?.resources).toEqual([
      { resourceId: "a", quantity: 1 },
      { resourceId: "b", quantity: 1 },
    ]);
    expect(search({ steps: twice, resources: [resource("a")] })).toEqual([]);
  });

  test("preparation keeps off the next record and may pass closing time", () => {
    const steps = [
      { minutes: 60, needs: [{ candidates: ["a"], prepMin: 15 }] },
    ];
    const held = [
      resource("a", { holdings: [{ ...at("11:00", "11:30"), quantity: 1 }] }),
    ];
    expect(starts({ steps, resources: held, limit: 99 }).at(-1)).toBe("09:45");
    expect(
      starts({
        steps,
        resources: held,
        resourcePrepMin: { a: 30 },
        limit: 99,
      }).at(-1)
    ).toBe("09:30");
    expect(starts({ steps, limit: 99 }).at(-1)).toBe("11:00");
    expect(search({ steps, limit: 1 })[0]?.steps[0]?.resources).toEqual([
      { resourceId: "a", quantity: 1, prepMin: 15 },
    ]);
  });

  test("a countable resource by the units left", () => {
    const steps = (quantity: number) => [
      { minutes: 60, needs: [{ candidates: ["m"], quantity }] },
    ];
    const resources = [
      resource("m", {
        capacity: 3,
        holdings: [{ ...at("09:00", "10:00"), quantity: 2 }],
      }),
    ];
    const first = (quantity: number) =>
      starts({ steps: steps(quantity), resources, limit: 1 });
    expect([first(1), first(2), first(4)]).toEqual([["09:00"], ["10:00"], []]);
  });

  test("the preferred one first, however late; else the least cut up, else the listed order", () => {
    const resources = [
      resource("a"),
      resource("b", {
        holdings: [{ ...at("09:00", "10:55"), quantity: 1 }],
      }),
    ];
    const chosen = (extra: Partial<SlotSearch>) =>
      search({ resources, ...extra }).map((slot) => [
        slot.startsAt.slice(11),
        slot.steps[0]?.resources[0]?.resourceId,
        slot.preferred,
      ]);
    expect(chosen({ preferred: ["b"], limit: 4 })).toEqual([
      ["10:55", "b", true],
      ["11:00", "b", true],
      ["09:00", "a", false],
      ["09:05", "a", false],
    ]);
    expect(chosen({ ...at("10:55", "11:55"), limit: 4 })).toEqual([
      ["10:55", "b", false],
    ]);
    expect(
      chosen({ limit: 1, resources: [resource("b"), resource("a")] })
    ).toEqual([["09:00", "a", false]]);
  });

  test("the customer's own times, except in a step that lets them go", () => {
    const steps = (holdsCustomer: boolean) => [
      { minutes: 30, needs: [{ candidates: ["a"] }] },
      { minutes: 60, needs: [], holdsCustomer },
    ];
    const extra = { customerBusy: [at("09:30", "10:30")], limit: 1 };
    expect(starts({ ...extra, steps: steps(true) })).toEqual(["10:30"]);
    expect(starts({ ...extra, steps: steps(false) })).toEqual(["09:00"]);
  });

  test("the last word on a step's resources tries the others", () => {
    const steps = [
      {
        minutes: 30,
        needs: [{ candidates: ["a", "b"] }, { candidates: ["r", "q"] }],
      },
      { minutes: 30, needs: [{ candidates: ["a", "b"] }] },
    ];
    const resources = ["a", "b", "r", "q"].map((id) => resource(id));
    const asked: string[] = [];
    const [slot] = search({
      steps,
      resources,
      limit: 1,
      accepts: (step, stretch, uses) => {
        const ids = uses.map((use) => use.resourceId).join("+");
        asked.push(`${step} ${stretch.startsAt.slice(11)} ${ids}`);
        return step === 0 ? ids === "b+q" : ids !== "a";
      },
    });
    expect(asked).toEqual([
      "0 09:00 a+r",
      "0 09:00 a+q",
      "0 09:00 b+r",
      "0 09:00 b+q",
      "1 09:30 a",
      "1 09:30 b",
    ]);
    expect(slot?.steps[1]?.resources[0]?.resourceId).toBe("b");
    expect(search({ steps, resources, accepts: () => false })).toEqual([]);
  });

  test("a candidate that is not among the resources is no candidate", () => {
    expect(
      search({ steps: [{ minutes: 5, needs: [{ candidates: ["x"] }] }] })
    ).toEqual([]);
  });
});

describe("validateSlotQuery", () => {
  const query = {
    steps: [{ minutes: 30, needs: [{ kind: "person" }] }],
    from: DAY,
    to: DAY,
  };
  const wrong = (extra: object): Record<string, string> =>
    validateSlotQuery({ ...query, ...extra } as never) as never;

  test("a whole query is fine", () => {
    expect(
      wrong({
        steps: [
          {
            minutes: 30,
            needs: [
              { resourceIds: ["a"], quantity: 2, prepMin: 5, as: "x" },
              { skills: ["boya"] },
            ],
            holdsCustomer: false,
          },
          { minutes: 5, needs: [] },
        ],
        gridMin: 15,
        limit: 100,
        branch: null,
        preferred: ["a"],
        resourcePrepMin: { a: 10 },
        customerBusy: [at("10:00", "11:00")],
        group: { type: "t", id: "1" },
        owner: { type: "t", id: "1" },
        record: { kind: "k" },
      })
    ).toEqual({});
  });

  test("the steps and their needs", () => {
    const steps = (value: unknown) => wrong({ steps: value }).steps;
    const need = (value: unknown) => steps([{ minutes: 30, needs: [value] }]);
    const none = "En az bir kaynak isteyen adımları girin.";
    const choose = "Adımın kaynağını, türünü ya da yetkinliğini seçin.";
    expect([null, [], [null], [{ minutes: 5, needs: [] }]].map(steps)).toEqual([
      none,
      none,
      none,
      none,
    ]);
    expect(
      steps(
        Array.from({ length: 21 }, () => ({
          minutes: 5,
          needs: [{ kind: "person" }],
        }))
      )
    ).toBe(none);
    expect(
      [null, {}, { skills: [] }, { resourceIds: [""] }, { skills: "x" }].map(
        need
      )
    ).toEqual([choose, choose, choose, choose, choose]);
    expect(need({ kind: "Not a key" })).toBe("Geçerli bir değer seçin.");
    expect(need({ kind: "person", prepMin: 1441 })).toBe(
      "0 ile 1440 arasında bir tam sayı girin."
    );
    expect(steps([{ needs: [{ kind: "person" }] }])).toBe("Bu alan zorunlu.");
    expect(
      steps([
        {
          minutes: 5,
          needs: [
            { kind: "person", as: "x" },
            { kind: "person", as: "x" },
          ],
        },
      ])
    ).toBe("Geçerli bir değer seçin.");
    expect(
      steps([
        { minutes: 10_080, needs: [{ kind: "person" }] },
        { minutes: 1, needs: [] },
      ])
    ).toBe("Süre en çok 10080 dakika olabilir.");
  });

  test("the days, the grid and the rest", () => {
    expect(wrong({ from: "x" })).toHaveProperty("from");
    expect(wrong({ to: "x" })).toHaveProperty("to");
    expect(wrong({ to: "2027-02-16" })).toEqual({
      to: "Aralık en çok 92 gün olabilir.",
    });
    expect(wrong({ gridMin: 7 })).toEqual({
      gridMin: "Aralık bir günü tam bölmeli (5, 10, 15, 30 dakika gibi).",
    });
    expect(
      Object.keys(
        wrong({
          limit: 101,
          preferred: "a",
          resourcePrepMin: { a: -1 },
          customerBusy: [at("11:00", "10:00"), null],
          group: null,
          owner: { type: "t" },
          record: null,
        })
      )
    ).toEqual([
      "limit",
      "preferred",
      "resourcePrepMin",
      "customerBusy",
      "group",
      "owner",
    ]);
    expect(Object.keys(wrong({ customerBusy: 1 }))).toEqual(["customerBusy"]);
  });
});
