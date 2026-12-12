import type { Id } from "@handijitcom/data";
import { describe, expect, expectTypeOf, test } from "vitest";

import {
  isSchedulingError,
  isWallTime,
  schedulingError,
  SCHEDULING_TEXTS,
  SchedulingError,
} from "../lib/index";
import type {
  AppointmentId,
  AppointmentInput,
  Conflict,
  ConflictItem,
  ResourceId,
  SchedulingApi,
  SchedulingClient,
  SchedulingErrorCode,
  SchedulingRefusal,
  SessionId,
} from "../lib/index";
import type { SchedulingEvent } from "../lib/sqlite";
import { setup } from "./support/scheduling";

describe("type surface", () => {
  test("should brand the ids by entity and keep them plain strings", () => {
    expectTypeOf<ResourceId>().toEqualTypeOf<Id<"scheduling.resource">>();
    expectTypeOf<AppointmentId>().toEqualTypeOf<Id<"scheduling.appointment">>();
    expectTypeOf<SessionId>().not.toEqualTypeOf<ResourceId>();
    expectTypeOf<ResourceId>().toExtend<string>();
  });

  test("should name the data contract's refusal codes only", () => {
    expectTypeOf<SchedulingErrorCode>().toEqualTypeOf<
      | "INVALID"
      | "NOT_FOUND"
      | "CONFLICT"
      | "WRONG_STATUS"
      | "BLOCKED"
      | "LIMIT_REACHED"
      | "PERIOD_LOCKED"
    >();
    expectTypeOf<"periodLocked">().toExtend<SchedulingRefusal>();
    expectTypeOf<"conflict">().toExtend<SchedulingRefusal>();
    const error = schedulingError(SCHEDULING_TEXTS, "hasAttendance");
    expect(error.code).toBe("BLOCKED");
    expectTypeOf(error.code).toEqualTypeOf<SchedulingErrorCode>();
    // @ts-expect-error a refusal is one of the texts' reasons
    expect(() => schedulingError(SCHEDULING_TEXTS, "NOPE")).toThrow(TypeError);
  });

  test("should narrow a conflict's item by whether it is in scope", () => {
    const item = {} as ConflictItem;
    if (item.visible) expectTypeOf(item.ownerId).toEqualTypeOf<string>();
    else expectTypeOf(item).not.toHaveProperty("ownerId");
    expectTypeOf<Conflict["kind"]>().toEqualTypeOf<
      | "overlap"
      | "capacity"
      | "unavailable"
      | "closed"
      | "out_of_service"
      | "constraint"
    >();
  });

  test("should narrow a wall time and a SchedulingError", () => {
    const value: unknown = "2026-11-16T10:00";
    if (isWallTime(value)) expectTypeOf(value).toEqualTypeOf<string>();
    const error: unknown = new SchedulingError("x", "INVALID");
    if (isSchedulingError(error))
      expectTypeOf(error.code).toEqualTypeOf<SchedulingErrorCode>();
  });

  test("should give every client method as a promise and keep the registrations in-process", () => {
    expectTypeOf<SchedulingClient["resources"]["get"]>().returns.toEqualTypeOf<
      Promise<ReturnType<SchedulingApi["resources"]["get"]>>
    >();
    expectTypeOf<SchedulingClient["resources"]>().not.toHaveProperty(
      "register"
    );
    expectTypeOf<SchedulingClient["sessions"]>().not.toHaveProperty(
      "registerKinds"
    );
    expectTypeOf<SchedulingApi["appointments"]>().not.toHaveProperty(
      "checkCapacity"
    );
    expectTypeOf<SchedulingApi["plan"]>().not.toHaveProperty("distribute");
    expectTypeOf<SchedulingApi["availability"]>().not.toHaveProperty("slots");
    expectTypeOf<AppointmentInput>().toHaveProperty("accountId");
    expectTypeOf<AppointmentInput>().not.toHaveProperty("contactId");
  });

  test("should tell the service's events apart by their type", () => {
    const { service, resource, events } = setup();
    service.appointments.save({
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
      resources: [{ resourceId: resource("Lift", "lift") }],
    });
    const [event] = events as [SchedulingEvent];
    if (event.type === "scheduling.appointment.saved")
      expectTypeOf(event.appointmentId).toEqualTypeOf<string>();
    expect(event.type).toBe("scheduling.appointment.saved");
    // @ts-expect-error a session's input needs its kind, duration and resources
    expect(() => service.sessions.save({ startsAt: "x" })).toThrow();
  });
});
