import { describe, expect, test } from "vitest";

import type { Conflict } from "../../lib/index";
import { refusal, setup, WEEK } from "../support/scheduling";

// Oto Servis V20: an appointment takes a lift and a mechanic; the same lift or mechanic at the
// same time refuses a second one, naming the resource and the time.

const garage = () => {
  const s = setup();
  s.service.calendar.save({ name: "Atölye", hours: WEEK });
  const lift = s.resource("Lift 1", "lift", {
    attributes: { type: "iki_direkli", loadKg: 3500 },
  });
  const lift2 = s.resource("Lift 2", "lift");
  const mechanic = s.resource("Usta Hasan", "person", { skills: ["mekanik"] });
  const other = s.resource("Usta Ali", "person", { skills: ["elektrik"] });
  return { ...s, lift, lift2, mechanic, other };
};

describe("appointments", () => {
  test("a lift and a mechanic, then a second booking on either at the same time is refused", () => {
    const { service, lift, lift2, mechanic, other, events } = garage();
    const first = service.appointments.save({
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:30",
      resources: [{ resourceId: lift }, { resourceId: mechanic }],
      title: "34 ABC 123 bakım",
      accountId: "c-1",
      subjectType: "asset.object",
      subjectId: "v-1",
    });
    expect(first).toMatchObject({
      status: "booked",
      version: 1,
      overrideReason: null,
    });
    expect(first.resources).toEqual([
      { resourceId: lift, quantity: 1 },
      { resourceId: mechanic, quantity: 1 },
    ]);
    expect(events).toEqual([
      { type: "scheduling.appointment.saved", appointmentId: first.id },
    ]);

    // The same lift with another mechanic.
    const byLift = refusal(() =>
      service.appointments.save({
        startsAt: "2026-11-16T11:00",
        endsAt: "2026-11-16T12:00",
        resources: [{ resourceId: lift }, { resourceId: other }],
      })
    );
    expect(byLift.code).toBe("CONFLICT");
    expect(byLift.message).toBe(
      "Lift 1 bu saatte dolu: Pazartesi 10:00–11:30 (16.11.2026), 34 ABC 123 bakım."
    );
    const conflicts = byLift.details.conflicts as Conflict[];
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      kind: "overlap",
      resourceId: lift,
      resourceName: "Lift 1",
      item: {
        visible: true,
        ownerType: "scheduling.appointment",
        ownerId: first.id,
      },
    });

    // The same mechanic on the other lift.
    const byMechanic = refusal(() =>
      service.appointments.save({
        startsAt: "2026-11-16T09:00",
        endsAt: "2026-11-16T10:30",
        resources: [{ resourceId: lift2 }, { resourceId: mechanic }],
      })
    );
    expect(byMechanic.message).toContain("Usta Hasan bu saatte dolu");

    // Back to back is fine: 11:30 to 12:30 on both.
    const next = service.appointments.save({
      startsAt: "2026-11-16T11:30",
      endsAt: "2026-11-16T12:30",
      resources: [{ resourceId: lift }, { resourceId: mechanic }],
    });
    expect(next.status).toBe("booked");
    expect(
      service.appointments.list({ resourceId: lift }).map((a) => a.id)
    ).toEqual([first.id, next.id]);
  });

  test("an override with a reason goes through and lands in the journal; without a reason it is refused", () => {
    const { service, db, lift } = garage();
    service.appointments.save({
      startsAt: "2026-11-16T10:00",
      endsAt: "2026-11-16T11:00",
      resources: [{ resourceId: lift }],
    });
    const input = {
      startsAt: "2026-11-16T10:30",
      endsAt: "2026-11-16T11:30",
      resources: [{ resourceId: lift }],
    };
    expect(
      refusal(() =>
        service.appointments.save(input, { override: { reason: " " } })
      )
    ).toMatchObject({
      code: "INVALID",
      fields: [{ field: "reason", message: "Gerekçeyi yazın." }],
    });
    const forced = service.appointments.save(input, {
      override: { reason: "Müşteri bekliyor" },
    });
    expect(forced.overrideReason).toBe("Müşteri bekliyor");
    const journal = db
      .prepare(
        "SELECT reason, changes FROM data_journal WHERE op = 'event' AND row_id = ?"
      )
      .get(forced.id) as { reason: string; changes: string };
    expect(journal.reason).toBe("Müşteri bekliyor");
    expect(journal.changes).toContain("scheduling.conflict.overridden");
    // An override with nothing to override keeps no reason.
    const clean = service.appointments.save(
      { ...input, startsAt: "2026-11-16T14:00", endsAt: "2026-11-16T15:00" },
      { override: { reason: "x" } }
    );
    expect(clean.overrideReason).toBeNull();
  });

  test("closed hours, a holiday and a broken lift are conflicts too", () => {
    const { service, lift, lift2 } = garage();
    const late = refusal(() =>
      service.appointments.save({
        startsAt: "2026-11-16T17:30",
        endsAt: "2026-11-16T18:30",
        resources: [{ resourceId: lift }],
      })
    );
    expect(late.message).toBe(
      "Lift 1 için Pazartesi 18:00–18:30 (16.11.2026) çalışma saatleri dışında ya da tatil."
    );
    // 29 Ekim 2026 is a Thursday and a public holiday.
    const holiday = service.appointments.check({
      startsAt: "2026-10-29T10:00",
      endsAt: "2026-10-29T11:00",
      resources: [{ resourceId: lift }],
    });
    expect(holiday.map((c) => c.kind)).toEqual(["closed"]);
    const broken = service.resources.get(lift2);
    service.resources.save({
      ...broken,
      id: broken.id,
      version: broken.version,
      status: "broken",
    });
    const both = refusal(() =>
      service.appointments.save({
        startsAt: "2026-11-16T10:00",
        endsAt: "2026-11-16T11:00",
        resources: [{ resourceId: lift2 }],
      })
    );
    expect(both.message).toBe("Lift 2 arızalı; hizmette değil.");
  });

  test("status, intake link to a work order, cancellation and the lists", () => {
    const { service, lift, mechanic, events } = garage();
    const booked = service.appointments.save({
      startsAt: "2026-11-17T09:00",
      endsAt: "2026-11-17T10:00",
      resources: [{ resourceId: lift }, { resourceId: mechanic }],
      accountId: "c-9",
      branch: "kadikoy",
    });
    const linked = service.appointments.link(booked.id, booked.version, {
      type: "workorder.work_order",
      id: "wo-1",
    });
    expect(linked).toMatchObject({
      status: "arrived",
      linkType: "workorder.work_order",
      linkId: "wo-1",
    });
    const kept = service.appointments.link(
      linked.id,
      linked.version,
      { type: "workorder.work_order", id: "wo-2" },
      { arrive: false }
    );
    expect(kept.status).toBe("arrived");
    const done = service.appointments.setStatus(kept.id, kept.version, "done");
    expect(done.status).toBe("done");
    expect(
      refusal(() => service.appointments.cancel(done.id, "Vazgeçti")).code
    ).toBe("WRONG_STATUS");

    const second = service.appointments.save({
      startsAt: "2026-11-18T09:00",
      endsAt: "2026-11-18T10:00",
      resources: [{ resourceId: lift }],
      accountId: "c-9",
      subjectType: "asset.object",
      subjectId: "v-9",
    });
    const cancelled = service.appointments.cancel(second.id, " Gelmeyecek ");
    expect(cancelled).toMatchObject({
      status: "cancelled",
      cancelReason: "Gelmeyecek",
    });
    expect(cancelled.cancelledAt).toMatch(/Z$/);
    expect(events.at(-1)).toEqual({
      type: "scheduling.appointment.cancelled",
      appointmentId: second.id,
      reason: "Gelmeyecek",
    });
    expect(
      refusal(() =>
        service.appointments.setStatus(second.id, cancelled.version, "booked")
      ).code
    ).toBe("WRONG_STATUS");
    expect(
      refusal(() =>
        service.appointments.link(second.id, cancelled.version, {
          type: "x",
          id: "y",
        })
      ).code
    ).toBe("WRONG_STATUS");
    // The cancelled one frees the lift.
    expect(
      service.appointments.check({
        startsAt: "2026-11-18T09:00",
        endsAt: "2026-11-18T10:00",
        resources: [{ resourceId: lift }],
      })
    ).toEqual([]);

    expect(service.appointments.list({ accountId: "c-9" })).toHaveLength(2);
    expect(
      service.appointments
        .list({ from: "2026-11-18", to: "2026-11-18" })
        .map((a) => a.id)
    ).toEqual([second.id]);
    expect(
      service.appointments.list({
        status: "cancelled",
        subjectType: "asset.object",
        subjectId: "v-9",
      })
    ).toHaveLength(1);
    expect(service.appointments.list({ branch: "kadikoy" })).toHaveLength(1);
    expect(service.appointments.list({ branch: null })).toHaveLength(1);
    expect(
      refusal(() =>
        service.appointments.setStatus(second.id, 1, "cancelled" as never)
      ).code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        service.appointments.link(booked.id, 1, { type: "", id: "" })
      ).code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        service.appointments.get("0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71")
      ).message
    ).toBe("Randevu bulunamadı.");
  });

  test("cancelled without a reason", () => {
    const { service, lift, events } = garage();
    const booked = service.appointments.save({
      startsAt: "2026-11-18T09:00",
      endsAt: "2026-11-18T10:00",
      resources: [{ resourceId: lift }],
    });
    expect(service.appointments.cancel(booked.id)).toMatchObject({
      status: "cancelled",
      cancelReason: null,
    });
    expect(events.at(-1)).toMatchObject({ reason: "" });
  });

  test("a cancellation is taken back, unless its hours were given away", () => {
    const { service, lift, events } = garage();
    const input = {
      // A day already past is taken back too.
      startsAt: "2026-11-10T09:00",
      endsAt: "2026-11-10T10:00",
      resources: [{ resourceId: lift }],
    };
    const booked = service.appointments.save(input);
    expect(
      refusal(() => service.appointments.reopen(booked.id, booked.version))
    ).toMatchObject({
      code: "WRONG_STATUS",
      message: "Bu kayıt iptal edilmiş değil; geri açılacak bir şey yok.",
    });
    const cancelled = service.appointments.cancel(booked.id, "Yanlışlıkla");
    expect(refusal(() => service.appointments.reopen(booked.id, 0)).code).toBe(
      "INVALID"
    );
    expect(() =>
      service.appointments.reopen(booked.id, booked.version)
    ).toThrow();
    const reopened = service.appointments.reopen(booked.id, cancelled.version);
    expect(reopened).toMatchObject({
      status: "booked",
      cancelReason: null,
      cancelledAt: null,
      startsAt: input.startsAt,
    });
    expect(events.at(-1)).toEqual({
      type: "scheduling.appointment.reopened",
      appointmentId: booked.id,
    });
    // Its hours are held again.
    expect(service.appointments.check(input)).toHaveLength(1);

    const again = service.appointments.cancel(booked.id);
    service.appointments.save(input);
    expect(
      refusal(() => service.appointments.reopen(booked.id, again.version)).code
    ).toBe("CONFLICT");
    expect(service.appointments.get(booked.id).status).toBe("cancelled");
    expect(
      service.appointments.reopen(booked.id, again.version, {
        override: { reason: "İkisi de gelecek" },
      })
    ).toMatchObject({ status: "booked", overrideReason: "İkisi de gelecek" });
  });

  test("one entered by mistake is deleted and its hours are free", () => {
    const { service, lift, events } = garage();
    const input = {
      startsAt: "2026-11-18T09:00",
      endsAt: "2026-11-18T10:00",
      resources: [{ resourceId: lift }],
    };
    const booked = service.appointments.save(input);
    expect(refusal(() => service.appointments.remove(booked.id, 0)).code).toBe(
      "INVALID"
    );
    expect(() =>
      service.appointments.remove(booked.id, booked.version + 1)
    ).toThrow();
    expect(service.appointments.check(input)).toHaveLength(1);
    expect(service.appointments.remove(booked.id, booked.version).id).toBe(
      booked.id
    );
    expect(events.at(-1)).toEqual({
      type: "scheduling.appointment.removed",
      appointmentId: booked.id,
    });
    expect(service.appointments.list()).toEqual([]);
    expect(service.appointments.check(input)).toEqual([]);
    expect(
      refusal(() => service.appointments.remove(booked.id, booked.version)).code
    ).toBe("NOT_FOUND");
  });

  test("nobody chosen yet: it is written without a resource and given one later", () => {
    const { service, mechanic } = garage();
    const input = {
      startsAt: "2026-11-18T09:00",
      endsAt: "2026-11-18T10:00",
      resources: [],
    };
    expect(refusal(() => service.appointments.save(input)).code).toBe(
      "INVALID"
    );
    const open = service.appointments.save({ ...input, unassigned: true });
    expect(open.resources).toEqual([]);
    const given = service.appointments.save({
      ...input,
      id: open.id,
      version: open.version,
      resources: [{ resourceId: mechanic }],
    });
    expect(given.resources).toEqual([{ resourceId: mechanic, quantity: 1 }]);
  });

  test("a past day is asked about once, only where the program wants it", () => {
    const { service, resource } = setup({ ask: { pastDay: true } });
    const lift = resource("Lift", "lift");
    const at = (day: string) => ({
      startsAt: `${day}T09:00`,
      endsAt: `${day}T10:00`,
      resources: [{ resourceId: lift }],
    });
    const asked = refusal(() => service.appointments.save(at("2026-11-11")));
    expect(asked).toMatchObject({
      code: "BLOCKED",
      message: "11.11.2026 geçmiş bir gün. Yine de bu güne yazılsın mı?",
      details: { reason: "pastDay", accept: "past_day" },
    });
    const past = service.appointments.save(at("2026-11-11"), {
      accept: ["past_day"],
    });
    // It stays on its day: nothing is asked again. Today is no past day.
    service.appointments.save({
      ...at("2026-11-11"),
      id: past.id,
      version: past.version,
      note: "Geldi",
    });
    service.appointments.save(at("2026-11-12"));
    const entry = {
      ...at("2026-11-10"),
      ownerType: "workorder.work_order",
      ownerId: "wo-1",
    };
    for (const write of [
      () => service.plan.save(entry),
      () =>
        service.plan.saveGroup({
          group: { type: "scheduling.appointment", id: past.id },
          entries: [entry],
        }),
    ])
      expect(refusal(write).details).toMatchObject({ accept: "past_day" });
    expect(service.plan.save(entry, { accept: ["past_day"] }).startsAt).toBe(
      entry.startsAt
    );
    // Without the option a past day is written, as it always was.
    const free = garage();
    free.service.appointments.save({
      ...at("2026-11-11"),
      resources: [{ resourceId: free.lift }],
    });
  });

  test("a no-show frees the resources; taking it back checks them again", () => {
    const { service, lift } = garage();
    const a = service.appointments.save({
      startsAt: "2026-11-19T09:00",
      endsAt: "2026-11-19T10:00",
      resources: [{ resourceId: lift }],
    });
    const noShow = service.appointments.setStatus(a.id, a.version, "no_show");
    const b = service.appointments.save({
      startsAt: "2026-11-19T09:30",
      endsAt: "2026-11-19T10:30",
      resources: [{ resourceId: lift }],
    });
    expect(
      refusal(() =>
        service.appointments.setStatus(a.id, noShow.version, "booked")
      ).code
    ).toBe("CONFLICT");
    service.appointments.cancel(b.id, "İptal");
    expect(
      service.appointments.setStatus(a.id, noShow.version, "booked").status
    ).toBe("booked");
  });

  test("an edit moves the booking and checks it against the others, not itself", () => {
    const { service, lift } = garage();
    const a = service.appointments.save({
      startsAt: "2026-11-20T09:00",
      endsAt: "2026-11-20T10:00",
      resources: [{ resourceId: lift }],
    });
    const moved = service.appointments.save({
      id: a.id,
      version: a.version,
      startsAt: "2026-11-20T09:30",
      endsAt: "2026-11-20T10:30",
      resources: [{ resourceId: lift }],
      note: "Yarım saat sonra",
    });
    expect(moved).toMatchObject({
      version: 2,
      startsAt: "2026-11-20T09:30",
      note: "Yarım saat sonra",
    });
    expect(
      service.appointments.check({
        ...moved,
        id: moved.id,
        resources: moved.resources,
      })
    ).toEqual([]);
  });

  test("bad input and unknown resources are refused before anything is written", () => {
    const { service, lift, mechanic } = garage();
    expect(
      refusal(() =>
        service.appointments.save({
          startsAt: "2026-11-20T10:00",
          endsAt: "2026-11-20T09:00",
          resources: [],
        })
      ).fields.map((f) => f.field)
    ).toEqual(["endsAt", "resources"]);
    expect(
      refusal(() =>
        service.appointments.save({
          startsAt: "2026-11-20T10:00",
          endsAt: "2026-11-20T11:00",
          resources: [{ resourceId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71" }],
        })
      ).message
    ).toBe("Kaynak bulunamadı.");
    expect(
      refusal(() =>
        service.appointments.save({
          startsAt: "2026-11-20T10:00",
          endsAt: "2026-11-20T11:00",
          resources: [{ resourceId: mechanic, quantity: 2 }],
        })
      ).code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        service.appointments.check({
          startsAt: "x",
          endsAt: "2026-11-20T11:00",
          resources: [{ resourceId: lift }],
        })
      ).code
    ).toBe("INVALID");
  });
});
