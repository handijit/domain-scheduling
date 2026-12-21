import { describe, expect, test } from "vitest";

import { staffResources } from "../../lib/sqlite";
import { refusal, setup } from "../support/scheduling";

const DAY = "2026-11-16";

const team = () => {
  const world = setup();
  const staff = staffResources(world.data, world.service, {
    subjectType: "employee.staff",
  });
  return { ...world, staff };
};

describe("people in the plan", () => {
  test("one resource a person: put in, changed, checked by version", () => {
    const { service, staff } = team();
    expect(staff.find("p-1")).toBeNull();
    const added = staff.save({
      personId: "p-1",
      name: "Hasan",
      skills: ["boya"],
      note: "Pazartesi geç gelir",
    });
    expect(added).toMatchObject({
      kind: "person",
      subjectType: "employee.staff",
      subjectId: "p-1",
    });
    // A field left out keeps its value, and no second resource is made.
    const renamed = staff.save({ personId: "p-1", name: "Hasan Usta" });
    expect(renamed).toMatchObject({
      id: added.id,
      version: 2,
      skills: ["boya"],
      note: "Pazartesi geç gelir",
    });
    expect(service.resources.list({ subjectId: "p-1" })).toHaveLength(1);
    expect(staff.ofPerson("p-1")).toEqual(renamed);
    expect(() =>
      staff.save({ personId: "p-1", name: "Eski", version: 1 })
    ).toThrow();
    // By its id: another person takes the resource over, seen at a version.
    expect(
      refusal(() => staff.save({ personId: "p-2", name: "Ali", id: added.id }))
        .fields
    ).toMatchObject([{ field: "version" }]);
    expect(
      staff.save({ personId: "p-2", name: "Ali", id: added.id, version: 2 })
        .subjectId
    ).toBe("p-2");
    expect(staff.find("p-1")).toBeNull();
  });

  test("someone who is not in the plan is refused in the program's words", () => {
    const { data, service, staff } = team();
    expect(refusal(() => staff.hours("p-9"))).toMatchObject({
      code: "NOT_FOUND",
      message: "Bu kişi planda yok; önce onu plana ekleyin.",
      details: { reason: "noResource" },
      fields: [{ field: "personId" }],
    });
    const chairs = staffResources({ data }, service, {
      subjectType: "salon.staff",
      kind: "object",
      texts: { errors: { noResource: "Usta planda yok." } },
    });
    expect(chairs.save({ personId: "s", name: "Ayşe" }).kind).toBe("object");
    expect(refusal(() => chairs.ofPerson("p-9")).message).toBe(
      "Usta planda yok."
    );
  });

  test("weekly hours are replaced whole, or not at all; days away stay", () => {
    const { service, staff } = team();
    const { id } = staff.save({ personId: "p-1", name: "Hasan" });
    const hours = [
      { weekday: 1, start: "09:00", end: "12:00" },
      { weekday: 1, start: "13:00", end: "18:00" },
    ];
    expect(staff.saveHours("p-1", hours)).toEqual(hours);
    staff.markAbsent({ personId: "p-1", from: "2026-11-23", to: "2026-11-23" });
    expect(() =>
      staff.saveHours("p-1", [
        { weekday: 2, start: "09:00", end: "12:00" },
        { weekday: 8, start: "09:00", end: "12:00" },
      ])
    ).toThrow();
    expect(staff.hours("p-1")).toEqual(hours);
    const late = [{ weekday: 1, start: "11:00", end: "18:00" }];
    staff.saveHours("p-1", late);
    expect(staff.hours("p-1")).toEqual(late);
    expect(
      service.availability.openHours({
        resourceId: id,
        from: DAY,
        to: "2026-11-23",
      })
    ).toMatchObject([
      { date: DAY, hours: [{ start: "11:00", end: "18:00" }] },
      ...Array.from({ length: 7 }, () => ({ hours: [] })),
    ]);
  });

  test("an absence names the engine's records it meets", () => {
    const { service, staff } = team();
    const { id } = staff.save({ personId: "p-1", name: "Hasan" });
    const at = (start: string, end: string) => ({
      startsAt: `${DAY}T${start}`,
      endsAt: `${DAY}T${end}`,
      resources: [{ resourceId: id }],
    });
    service.plan.save({
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
      title: "34 ABC 123",
      ...at("09:00", "10:00"),
    });
    service.plan.saveGroup({
      group: { type: "salon.appointment", id: "a-1" },
      entries: [
        {
          ownerType: "salon.appointment_step",
          ownerId: "s-1",
          ...at("10:00", "11:00"),
        },
      ],
    });
    const appointment = service.appointments.save(at("11:00", "12:00"));
    service.appointments.save(at("15:00", "16:00"));
    const absence = staff.markAbsent({
      personId: "p-1",
      from: DAY,
      to: DAY,
      start: "09:00",
      end: "13:00",
      note: "Hasta",
    });
    expect(absence.resourceId).toBe(id);
    expect(absence.affected).toEqual([
      {
        type: "workorder.work_order",
        id: "wo-1",
        group: null,
        title: "34 ABC 123",
        startsAt: `${DAY}T09:00`,
        endsAt: `${DAY}T10:00`,
      },
      {
        type: "salon.appointment_step",
        id: "s-1",
        group: { type: "salon.appointment", id: "a-1" },
        title: null,
        startsAt: `${DAY}T10:00`,
        endsAt: `${DAY}T11:00`,
      },
      {
        type: "scheduling.appointment",
        id: appointment.id,
        group: null,
        title: null,
        startsAt: `${DAY}T11:00`,
        endsAt: `${DAY}T12:00`,
      },
    ]);
  });
});
