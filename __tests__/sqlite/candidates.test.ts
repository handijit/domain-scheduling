import { describe, expect, test } from "vitest";

import type { ConstraintSubject, PlanningConstraint } from "../../lib/index";
import { refusal, setup } from "../support/scheduling";

// A sector planning constraint (a music room without a piano) filters the candidates and refuses
// a write; the session kinds are a value list a sector package extends. Re-staffing
// (`staff.substitute.suggest`, `planning.reschedule.suggest`) asks for the candidates of a
// stretch.

const lesson = {
  kind: "group",
  durationMin: 60,
  groupType: "membership.group",
  groupId: "g-1",
};

/** Rooms without a piano are unsuitable for a piano lesson; the reason names the room. */
const piano: PlanningConstraint = (subject: ConstraintSubject) =>
  subject.kind === "piano_lesson"
    ? subject.resources
        .filter(
          ({ resource }) =>
            resource.kind === "object" && resource.attributes.piano !== true
        )
        .map(({ resource }) => ({
          resourceId: resource.id,
          reason: `${resource.name} odasında piyano yok.`,
        }))
    : [];

describe("candidates", () => {
  test("free, open and in service come first by their order; all: the others with their conflicts", () => {
    const { service, resource } = setup();
    const ali = resource("Usta Ali", "person", {
      skills: ["elektrik"],
      region: "kadikoy",
      sortOrder: 2,
    });
    const veli = resource("Usta Veli", "person", {
      skills: ["elektrik"],
      region: null,
      sortOrder: 1,
    });
    const can = resource("Usta Can", "person", {
      skills: ["elektrik"],
      region: "atasehir",
    });
    const broken = resource("Usta Ege", "person", {
      skills: ["elektrik"],
      status: "broken",
    });
    resource("Usta Mert", "person", { skills: ["mekanik"] });
    const job = service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
      startsAt: "2026-11-16T09:00",
      endsAt: "2026-11-16T12:00",
      resources: [{ resourceId: veli }],
    });
    const stretch = {
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
    };

    expect(
      service.resources
        .candidates({ ...stretch, kind: "person", skills: ["elektrik"] })
        .map((each) => each.resource.id)
    ).toEqual([can, ali]);
    const every = service.resources.candidates({
      ...stretch,
      skills: ["elektrik"],
      all: true,
    });
    expect(every.map((each) => [each.resource.name, each.fits])).toEqual([
      ["Usta Can", true],
      ["Usta Ali", true],
      ["Usta Ege", false],
      ["Usta Veli", false],
    ]);
    expect(every[3]?.conflicts.map((c) => c.kind)).toEqual(["overlap"]);
    expect(every[2]?.conflicts.map((c) => c.kind)).toEqual(["out_of_service"]);
    expect(broken).toBe(every[2]?.resource.id);

    // A region: its own resources and those of every region (`planning.reschedule.suggest`).
    expect(
      service.resources
        .candidates({ ...stretch, region: "kadikoy", all: true })
        .map((each) => each.resource.name)
    ).toEqual(["Usta Mert", "Usta Ali", "Usta Ege", "Usta Veli"]);
    // A branch: only its resources.
    expect(
      service.resources.candidates({ ...stretch, branch: "merkez", all: true })
    ).toEqual([]);
    // The record being moved does not stand in its own way.
    expect(
      service.resources
        .candidates({
          ...stretch,
          resourceIds: [veli],
          owner: { type: "scheduling.plan", id: job.id },
        })
        .map((each) => each.resource.id)
    ).toEqual([veli]);
    expect(
      refusal(() =>
        service.resources.candidates({
          startsAt: "2026-11-16T11:00",
          endsAt: "2026-11-16T10:00",
          kind: "Usta",
          skills: [""],
          branch: 5 as unknown as string,
          region: "x".repeat(101),
          resourceIds: [3 as unknown as string],
          quantity: 0,
          owner: { type: "", id: "" },
          record: { kind: 4 as unknown as string, capacity: -1 },
          all: "yes" as unknown as boolean,
        })
      ).fields.map((issue) => issue.field)
    ).toEqual([
      "endsAt",
      "kind",
      "skills",
      "branch",
      "region",
      "resourceIds",
      "quantity",
      "owner",
      "record",
      "all",
    ]);
    expect(
      refusal(() =>
        service.resources.candidates({
          ...stretch,
          owner: null as unknown as { type: string; id: string },
          record: null as unknown as object,
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["owner"]);
  });

  test("a countable resource fits while enough units are left", () => {
    const { service, counts, resource } = setup();
    counts.set("lanes", 3);
    const lanes = resource("Peronlar", "countable", {
      subjectType: "asset.countable",
      subjectId: "lanes",
    });
    service.appointments.save({
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
      resources: [{ resourceId: lanes, quantity: 2 }],
    });
    const ask = (quantity?: number) =>
      service.resources.candidates({
        startsAt: "2026-11-16T10:00",
        endsAt: "2026-11-16T11:00",
        kind: "countable",
        ...(quantity === undefined ? {} : { quantity }),
      }).length;
    expect(ask()).toBe(1);
    expect(ask(1)).toBe(1);
    expect(ask(2)).toBe(0);
  });
});

describe("sector planning constraints", () => {
  test("filter the candidates, refuse a session, a series, an appointment and a plan entry unless overridden", () => {
    const { service, resource, data } = setup();
    const told: ConstraintSubject[] = [];
    service.resources.registerConstraint("room_gear", (subject) => {
      told.push(subject);
      return piano(subject);
    });
    const teacher = resource("Öğretmen T", "person");
    const plain = resource("Derslik 1", "object", { sortOrder: 1 });
    const grand = resource("Derslik 2", "object", {
      attributes: { piano: true },
      sortOrder: 2,
    });
    const stretch = {
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
    };

    expect(
      service.resources
        .candidates({
          ...stretch,
          kind: "object",
          record: {
            kind: "piano_lesson",
            groupType: "membership.group",
            groupId: "g-1",
            capacity: 4,
          },
        })
        .map((each) => each.resource.id)
    ).toEqual([grand]);
    expect(told.at(-1)).toMatchObject({
      record: "candidate",
      id: null,
      kind: "piano_lesson",
      groupType: "membership.group",
      groupId: "g-1",
      capacity: 4,
      ...stretch,
    });
    const both = service.resources.candidates({
      ...stretch,
      kind: "object",
      record: { kind: "piano_lesson" },
      all: true,
    });
    expect(both[1]?.conflicts).toEqual([
      {
        kind: "constraint",
        resourceId: plain,
        resourceName: "Derslik 1",
        ...stretch,
        item: null,
        capacity: null,
        used: null,
        rule: "room_gear",
        reason: "Derslik 1 odasında piyano yok.",
      },
    ]);
    // Another kind of lesson takes either room.
    expect(
      service.resources.candidates({ ...stretch, kind: "object" })
    ).toHaveLength(2);

    const session = {
      ...lesson,
      kind: "piano_lesson",
      startsAt: stretch.startsAt,
      capacity: 1,
      resources: [{ resourceId: teacher }, { resourceId: plain }],
    };
    expect(service.sessions.check(session).map((c) => c.kind)).toEqual([
      "constraint",
    ]);
    const refused = refusal(() => service.sessions.save(session));
    expect(refused.code).toBe("CONFLICT");
    expect(refused.message).toBe(
      "Derslik 1 bu kayıt için uygun değil: Derslik 1 odasında piyano yok."
    );
    expect(told.at(-1)).toMatchObject({
      record: "session",
      kind: "piano_lesson",
      capacity: 1,
      resources: [
        { resource: { id: teacher }, quantity: 1 },
        { resource: { id: plain }, quantity: 1 },
      ],
    });
    const forced = service.sessions.save(session, {
      override: { reason: "Piyano getirilecek" },
    });
    expect(forced.overrideReason).toBe("Piyano getirilecek");
    const journal = data.db
      .prepare(
        "SELECT changes FROM data_journal WHERE table_name = 'scheduling_session' AND op = 'event'"
      )
      .all() as { changes: string }[];
    expect(journal[0]?.changes).toContain("room_gear");
    expect(
      service.sessions.save({
        ...session,
        startsAt: "2026-11-16T12:00",
        resources: [{ resourceId: teacher }, { resourceId: grand }],
      }).status
    ).toBe("planned");

    // A series checks every occurrence against the constraint.
    const series = {
      ...session,
      startsAt: undefined,
      rule: {
        schema: 1,
        frequency: "weekly",
        start: "2026-11-23",
        time: "10:00",
        end: { count: 2 },
      },
    };
    const preview = service.sessions.previewSeries(series);
    expect(preview.map((each) => each.conflicts.map((c) => c.kind))).toEqual([
      ["constraint"],
      ["constraint"],
    ]);
    expect(told.at(-1)).toMatchObject({ record: "series", id: null });
    expect(refusal(() => service.sessions.saveSeries(series)).code).toBe(
      "CONFLICT"
    );

    // An appointment and a plan entry are asked too (the constraint here leaves them alone).
    service.appointments.save({
      ...stretch,
      startsAt: "2026-11-17T10:00",
      endsAt: "2026-11-17T11:00",
      branch: "kadikoy",
      resources: [{ resourceId: plain }],
    });
    expect(told.at(-1)).toMatchObject({
      record: "appointment",
      kind: null,
      branch: "kadikoy",
    });
    const entry = service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
      startsAt: "2026-11-18T10:00",
      endsAt: "2026-11-18T11:00",
      resources: [{ resourceId: plain }],
    });
    expect(told.at(-1)).toMatchObject({ record: "plan", groupId: null });
    // The entry's own holding does not count against it.
    expect(
      service.plan.check({
        id: entry.id,
        ownerType: "workorder.work_order",
        ownerId: "wo-1",
        startsAt: "2026-11-18T10:00",
        endsAt: "2026-11-18T11:00",
        resources: [{ resourceId: plain }],
      })
    ).toEqual([]);
  });

  test("given as an option; a finding about a resource the record does not hold is left out; a bad registration throws", () => {
    const { service, resource } = setup({
      constraints: {
        stray: () => [{ resourceId: "someone-else", reason: "x" }],
        silent: () => undefined,
      },
    });
    const room = resource("Derslik", "object");
    expect(
      service.appointments.check({
        startsAt: "2026-11-16T10:00",
        endsAt: "2026-11-16T11:00",
        resources: [{ resourceId: room }],
      })
    ).toEqual([]);
    expect(() =>
      service.resources.registerConstraint("Room Gear", piano)
    ).toThrow(TypeError);
    expect(() =>
      service.resources.registerConstraint(
        "room_gear",
        "no" as unknown as PlanningConstraint
      )
    ).toThrow(TypeError);
  });
});

describe("session kinds", () => {
  test("open until a program names its kinds; then the module's and the registered ones only", () => {
    const { service, resource } = setup();
    const teacher = resource("Öğretmen T", "person");
    const at = (startsAt: string, kind: string) => ({
      ...lesson,
      kind,
      startsAt,
      resources: [{ resourceId: teacher }],
    });
    expect(service.sessions.kinds()).toEqual(["group", "one_to_one", "duet"]);
    expect(service.sessions.save(at("2026-11-16T10:00", "anything")).kind).toBe(
      "anything"
    );
    service.sessions.registerKinds([
      "reservation",
      "event",
      "match",
      "night_roll",
    ]);
    expect(service.sessions.kinds()).toEqual([
      "group",
      "one_to_one",
      "duet",
      "reservation",
      "event",
      "match",
      "night_roll",
    ]);
    expect(
      service.sessions.save(at("2026-11-16T12:00", "night_roll")).kind
    ).toBe("night_roll");
    const unknown = refusal(() =>
      service.sessions.save(at("2026-11-16T14:00", "shift"))
    );
    expect(unknown.fields).toEqual([
      { field: "kind", message: "Bu seans türü tanımlı değil." },
    ]);
    expect(
      refusal(() => service.sessions.check(at("2026-11-16T14:00", "shift")))
        .code
    ).toBe("INVALID");
    const series = {
      ...at("2026-11-16T14:00", "shift"),
      rule: {
        schema: 1,
        frequency: "weekly",
        start: "2026-11-23",
        time: "10:00",
        end: { count: 1 },
      },
    };
    expect(refusal(() => service.sessions.previewSeries(series)).code).toBe(
      "INVALID"
    );
    expect(refusal(() => service.sessions.saveSeries(series)).code).toBe(
      "INVALID"
    );
    // A malformed kind keeps the format's sentence.
    expect(
      refusal(() => service.sessions.save(at("2026-11-16T14:00", "Shift")))
        .fields
    ).toEqual([{ field: "kind", message: "Geçerli bir değer seçin." }]);
    expect(() => service.sessions.registerKinds(["Gece"])).toThrow(TypeError);
    expect(() =>
      service.sessions.registerKinds("night_roll" as unknown as string[])
    ).toThrow(TypeError);
  });

  test("given as an option, even empty, the list is closed", () => {
    const { service } = setup({ sessionKinds: [] });
    expect(service.sessions.kinds()).toEqual(["group", "one_to_one", "duet"]);
    const { service: sport } = setup({ sessionKinds: ["match"] });
    expect(sport.sessions.kinds()).toContain("match");
  });
});

describe("attendance sources", () => {
  test("a roll-call sheet typed back in and a history import are sources of their own", () => {
    const { service, resource } = setup();
    const teacher = resource("Öğretmen T", "person");
    const session = service.sessions.save({
      ...lesson,
      startsAt: "2026-11-16T10:00",
      resources: [{ resourceId: teacher }],
    });
    expect(
      service.attendance.mark(session.id, "c-1", "present", "sheet").source
    ).toBe("sheet");
    expect(
      service.attendance.enroll(session.id, "c-2", { source: "import" }).source
    ).toBe("import");
  });
});
