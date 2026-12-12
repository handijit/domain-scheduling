import { ServiceError } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  conflictMessage,
  describeConflict,
  describeItem,
  fieldErrorsOf,
  fillText,
  hasErrors,
  isSchedulingError,
  mergeSchedulingTexts,
  SCHEDULING_ERROR_REVIVERS,
  SCHEDULING_TEXTS,
  SchedulingError,
  schedulingError,
} from "../../lib/index";
import type { Conflict } from "../../lib/index";
import { setup } from "../support/scheduling";

describe("texts and errors", () => {
  test("a program's words replace any sentence; a missing value stays as written", () => {
    const texts = mergeSchedulingTexts({
      records: { session: "Ders" },
      conflicts: { more: "+{count}" },
    });
    expect(texts.records.session).toBe("Ders");
    expect(texts.records.resource).toBe("Kaynak");
    expect(fillText("{a} ve {b}", { a: 1 })).toBe("1 ve {b}");
    expect(mergeSchedulingTexts()).toEqual(SCHEDULING_TEXTS);
    const { service } = setup({
      texts: {
        records: { session: "Ders" },
        errors: { notFound: "{record} yok." },
      },
    });
    expect(() => service.sessions.get("x")).toThrow("Ders yok.");
  });

  test("SchedulingError is data's ServiceError and crosses a process whole", () => {
    const error = schedulingError(
      SCHEDULING_TEXTS,
      "invalid",
      {},
      { name: "Bu alan zorunlu.", note: undefined }
    );
    expect(error).toBeInstanceOf(ServiceError);
    expect(error.fields).toEqual([
      { field: "name", message: "Bu alan zorunlu." },
    ]);
    expect(isSchedulingError(error)).toBe(true);
    expect(isSchedulingError(new Error("x"))).toBe(false);
    const revived = SCHEDULING_ERROR_REVIVERS.SchedulingError(error.toJSON());
    expect(revived).toBeInstanceOf(SchedulingError);
    expect(revived.code).toBe("INVALID");
    expect(revived.details).toEqual({ reason: "invalid" });
    expect(
      fieldErrorsOf([
        { field: "a", message: "1" },
        { field: "a", message: "2" },
      ])
    ).toEqual({ a: "1" });
    expect(hasErrors({ a: undefined })).toBe(false);
    expect(new SchedulingError("m", "NOT_FOUND").fields).toEqual([]);
  });

  test("the sentences of conflicts", () => {
    const base: Conflict = {
      kind: "overlap",
      resourceId: "r" as never,
      resourceName: "Lift",
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
      item: null,
      capacity: null,
      used: null,
    };
    expect(describeConflict(base)).toBe(
      "Lift bu saatte dolu: Pazartesi 10:00–11:00 (16.11.2026)."
    );
    expect(describeConflict({ ...base, kind: "capacity" })).toContain(
      "en çok 1 birim"
    );
    expect(
      describeItem({
        visible: true,
        ownerType: "t",
        ownerId: "i",
        title: null,
        branch: null,
        branchName: "",
        groupName: null,
        startsAt: base.startsAt,
        endsAt: base.endsAt,
      })
    ).toBe("Pazartesi 10:00–11:00 (16.11.2026)");
    expect(
      describeItem({
        visible: false,
        branchName: null,
        groupName: null,
        startsAt: base.startsAt,
        endsAt: base.endsAt,
      })
    ).toBe("Pazartesi 10:00–11:00 (16.11.2026)");
    expect(conflictMessage([base, base, base])).toBe(
      "Lift bu saatte dolu: Pazartesi 10:00–11:00 (16.11.2026). Başka 2 çakışma daha var."
    );
  });
});
