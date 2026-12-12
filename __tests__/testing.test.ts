import { describe, expect, test } from "vitest";

import {
  createSchedulingClient,
  createSchedulingDispatcher,
  isSchedulingError,
  SCHEDULING_API_METHODS,
  SCHEDULING_WRITE_METHODS,
} from "../lib/index";
import { asSchedulingClient } from "../lib/testing";
import { setup } from "./support/scheduling";

describe("the bridge", () => {
  test("asSchedulingClient: the groups as promises, data as a clone, refusals as SchedulingError with their conflicts", async () => {
    const { service, resource } = setup();
    const lift = resource("Lift", "lift");
    let expired = false;
    const client = asSchedulingClient(service, { readOnly: () => expired });
    const booked = await client.appointments.save({
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
      resources: [{ resourceId: lift }],
    });
    expect(booked.status).toBe("booked");
    const refusal = await client.appointments
      .save({
        startsAt: "2026-11-16T10:30",
        endsAt: "2026-11-16T11:30",
        resources: [{ resourceId: lift }],
      })
      .catch((error: unknown) => error);
    expect(isSchedulingError(refusal)).toBe(true);
    expect(
      (refusal as { details: { conflicts: unknown[] } }).details.conflicts
    ).toHaveLength(1);
    expect(
      (await client.freeSlots({ from: "2026-11-16", to: "2026-11-16" })).length
    ).toBe(0);
    expect((await client.rebuild()).allocations).toBe(1);
    expired = true;
    await expect(
      client.resources.save({ kind: "person", name: "X" })
    ).rejects.toThrow();
    await expect(client.resources.list()).resolves.toHaveLength(1);
    expect(asSchedulingClient(service)).toHaveProperty("attendance.mark");
  });

  test("the client and the dispatcher speak the dotted names; register stays in-process", async () => {
    const { service } = setup();
    const dispatch = createSchedulingDispatcher(service, {
      readOnly: () => false,
    });
    const client = createSchedulingClient((method, args) =>
      dispatch(method, args, undefined)
    );
    expect((await client.statusRules.list()).length).toBe(11);
    expect(
      await client.occupancy({
        resource: (await client.resources.save({ kind: "lift", name: "L" })).id,
        from: "2026-11-16",
        to: "2026-11-16",
      })
    ).toMatchObject({ peak: 0 });
    expect("register" in client.resources).toBe(false);
    expect(SCHEDULING_API_METHODS).not.toContain("resources.register");
    expect(SCHEDULING_WRITE_METHODS[0]).toBe("resources.save");
    expect(SCHEDULING_WRITE_METHODS).not.toContain("plan.board");
    const plain = createSchedulingDispatcher(service);
    expect(await plain("calendar.list", [], undefined)).toEqual({
      ok: true,
      value: [],
    });
  });
});
