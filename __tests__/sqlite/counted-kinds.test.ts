import { expect, test } from "vitest";

import { refusal, setup, WEEK } from "../support/scheduling";

const DAY = "2026-11-16";
const HOUR = { startsAt: `${DAY}T10:00`, endsAt: `${DAY}T11:00` };

test("a kind of the engine's that counts takes as many records at once as it has units", () => {
  const { service, resource } = setup({
    resources: {
      wet_area: {
        capacity: ({ attributes }) => (attributes.capacity ?? 0) as number,
      },
    },
  });
  service.calendar.save({ name: "Spa", hours: WEEK });
  const wet = resource("Hamam", "wet_area", { attributes: { capacity: 3 } });
  const book = (quantity?: number) =>
    service.appointments.save({
      ...HOUR,
      resources: [
        { resourceId: wet, ...(quantity === undefined ? {} : { quantity }) },
      ],
    });
  book();
  const candidates = (quantity: number) =>
    service.resources.candidates({ ...HOUR, kind: "wet_area", quantity });
  expect(candidates(2)).toHaveLength(1);
  expect(candidates(3)).toHaveLength(0);
  book(2);
  expect(refusal(() => book()).details).toMatchObject({
    conflicts: [{ kind: "capacity", capacity: 3, used: 4 }],
  });
  const first = () =>
    service.slots.suggest({
      steps: [{ minutes: 60, needs: [{ kind: "wet_area" }] }],
      from: `${DAY}T10:00`,
      to: `${DAY}T18:00`,
      limit: 1,
    })[0]?.startsAt;
  expect(first()).toBe(`${DAY}T11:00`);

  // Without a count a kind holds one record, and never two units.
  const bath = resource("Küvet", "wet_area");
  const one = { ...HOUR, resources: [{ resourceId: bath }] };
  service.appointments.save(one);
  expect(refusal(() => service.appointments.save(one)).details).toMatchObject({
    conflicts: [{ kind: "overlap" }],
  });
  expect(
    refusal(() =>
      service.appointments.save({
        ...HOUR,
        resources: [{ resourceId: bath, quantity: 2 }],
      })
    ).code
  ).toBe("INVALID");
});
