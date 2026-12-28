import { describe, expect, test } from "vitest";

import { DataError } from "@handijitcom/data";

import type { SchedulingEvent } from "../../lib/sqlite";
import { NOW, refusal, setup } from "../support/scheduling";

// Roll call, status rules, the waiting list, the cancellation window and make-up seats (engine
// rules 6, 8, 9; the course brief's V03, V09 and scenarios 5, 6).

/** The code a stale write throws: data's `VERSION_CONFLICT`. */
const staleCode = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (error instanceof DataError) return error.code;
    throw error;
  }
  return "none";
};

const classroom = (options: Parameters<typeof setup>[0] = {}) => {
  const s = setup(options);
  const teacher = s.resource("Eğitmen", "person");
  const session = (startsAt: string, extra: Record<string, unknown> = {}) =>
    s.service.sessions.save({
      kind: "group_lesson",
      startsAt,
      durationMin: 60,
      resources: [{ resourceId: teacher }],
      ...extra,
    });
  return { ...s, teacher, session };
};

const marks = (events: SchedulingEvent[]) =>
  events.filter((event) => event.type === "scheduling.attendance.marked");

/** The whole minutes from `now` to an instant, the test clock's milliseconds dropped. */
const afterNow = (instant: string | null | undefined, now: string): number =>
  Math.floor((Date.parse(instant as string) - Date.parse(now)) / 60_000);

describe("attendance", () => {
  test("a mark is taken back to what was before it, only while nobody changed it", () => {
    const { data, events, service, session } = classroom({
      writeGuard: ({ op, session: target }) =>
        op === "delete" && target?.title === "Kapalı" ? "Dönem kapalı." : null,
    });
    const lesson = session("2026-11-13T10:00");
    const { attendance } = service;
    const only = () => attendance.list(lesson.id)[0];
    const version = () => service.sessions.get(lesson.id).version;
    // Nothing before it: the row goes, the session's copy is stale, and a new mark starts anew.
    const mark = attendance.mark(lesson.id, "ali", "present", "manual");
    const marked = version();
    expect(
      attendance.unmark(lesson.id, "ali", {
        version: mark.version,
        previous: null,
      })
    ).toBeNull();
    expect(only()).toBeUndefined();
    expect(version()).toBeGreaterThan(marked);
    expect(events.at(-1)).toMatchObject({
      type: "scheduling.attendance.unmarked",
      contactId: "ali",
      attendanceId: mark.id,
      previousStatus: "present",
      previousRule: { deducts: true },
    });
    expect(
      data.db
        .prepare("SELECT COUNT(*) AS n FROM data_journal WHERE row_id = ?")
        .get(mark.id)
    ).toEqual({ n: 2 });
    // A seat, then another mark, each as it was.
    const seat = attendance.enroll(lesson.id, "ali", { note: "Ön sıra" });
    const late = attendance.mark(lesson.id, "ali", "late", "card", {
      note: "Servis",
    });
    const sick = attendance.mark(lesson.id, "ali", "sick", "manual");
    expect(
      attendance.unmark(lesson.id, "ali", {
        version: sick.version,
        previous: late,
      })
    ).toMatchObject({
      status: "late",
      source: "card",
      markedAt: late.markedAt,
    });
    expect(marks(events).at(-1)).toMatchObject({
      status: "late",
      previousStatus: "sick",
    });
    attendance.unmark(lesson.id, "ali", {
      version: only()?.version as number,
      previous: seat,
    });
    expect(only()).toMatchObject({
      status: "enrolled",
      markedAt: null,
      note: "Ön sıra",
    });
    // The teacher's word since the mark stands, whatever was before.
    const came = attendance.mark(lesson.id, "ali", "present", "manual");
    attendance.mark(lesson.id, "ali", "absent", "manual");
    for (const previous of [null, seat])
      expect(
        staleCode(() =>
          attendance.unmark(lesson.id, "ali", {
            version: came.version,
            previous,
          })
        )
      ).toBe("VERSION_CONFLICT");
    expect(only()?.status).toBe("absent");
    // A closed roll call keeps a mark for everyone, but takes a correction back.
    service.attendance.close(lesson.id);
    const fixed = attendance.mark(lesson.id, "ali", "excused", "manual");
    for (const previous of [null, seat])
      expect(
        refusal(() =>
          attendance.unmark(lesson.id, "ali", {
            version: fixed.version,
            previous,
          })
        ).message
      ).toBe("Bu seansın yoklaması zaten kapatıldı.");
    attendance.unmark(lesson.id, "ali", {
      version: fixed.version,
      previous: { ...came, status: "absent" },
    });
    expect(only()?.status).toBe("absent");
    // Refusals: nobody there, no such status, a locked period.
    expect(
      refusal(() =>
        attendance.unmark(lesson.id, "veli", { version: 1, previous: null })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        attendance.unmark(lesson.id, "ali", {
          version: 1,
          previous: { ...came, status: "x" as never },
        })
      ).code
    ).toBe("INVALID");
    const locked = session("2026-11-14T10:00", { title: "Kapalı" });
    const kept = attendance.mark(locked.id, "ali", "present", "manual");
    expect(
      refusal(() =>
        attendance.unmark(locked.id, "ali", {
          version: kept.version,
          previous: null,
        })
      ).message
    ).toBe("Dönem kapalı.");
    expect(attendance.list(locked.id)).toHaveLength(1);
  });

  test("marks raise one event per change, with the status rule; a correction carries the one before", () => {
    const { service, session, events } = classroom();
    const lesson = session("2026-11-13T10:00");
    const present = service.attendance.mark(
      lesson.id,
      "ali",
      "present",
      "card"
    );
    expect(present).toMatchObject({
      status: "present",
      source: "card",
      makeup: false,
      waitlistNo: null,
    });
    expect(present.markedAt).toMatch(/Z$/);
    // The same mark again changes nothing and says nothing.
    service.attendance.mark(lesson.id, "ali", "present", "card");
    const sick = service.attendance.mark(lesson.id, "ali", "sick", "manual", {
      note: "Rapor",
      makeup: true,
    });
    expect(sick).toMatchObject({
      status: "sick",
      note: "Rapor",
      makeup: true,
      version: 2,
    });
    const [first, correction] = marks(events) as Extract<
      SchedulingEvent,
      { type: "scheduling.attendance.marked" }
    >[];
    expect(first).toMatchObject({
      status: "present",
      previousStatus: null,
      previousRule: null,
      rule: { deducts: true },
    });
    expect(correction).toMatchObject({
      status: "sick",
      previousStatus: "present",
      rule: { deducts: false, grantsMakeup: true },
      previousRule: { deducts: true },
    });
    expect(marks(events)).toHaveLength(2);
  });

  test("close: the session is held, the event lists every mark and its rule; closing twice is refused", () => {
    const { service, session, events } = classroom();
    const lesson = session("2026-11-13T11:00");
    service.attendance.mark(lesson.id, "ali", "present", "manual");
    service.attendance.mark(lesson.id, "veli", "absent", "manual");
    const closed = service.attendance.close(lesson.id);
    expect(closed.session).toMatchObject({ status: "done" });
    expect(closed.session.attendanceClosedAt).toMatch(/Z$/);
    expect(
      closed.attendance.map((a) => [a.contactId, a.status, a.rule.notifies])
    ).toEqual([
      ["ali", "present", false],
      ["veli", "absent", true],
    ]);
    expect(events.at(-1)).toMatchObject({
      type: "scheduling.attendance.closed",
      sessionId: lesson.id,
    });
    expect(refusal(() => service.attendance.close(lesson.id)).code).toBe(
      "WRONG_STATUS"
    );
    // A correction after closing is still a mark (scenario 5).
    expect(
      service.attendance.mark(lesson.id, "ali", "sick", "manual").status
    ).toBe("sick");
    expect(service.attendance.list(lesson.id).map((a) => a.contactId)).toEqual([
      "ali",
      "veli",
    ]);
    // The board shows it held.
    expect(
      service.plan.board({ from: "2026-11-13", to: "2026-11-13" }).items[0]
        ?.status
    ).toBe("done");
  });

  test("reopen: a closed roll call takes marks again, its marks as they were, and closes once more", () => {
    const { service, session, events } = classroom({
      writeGuard: ({ op, session: target }) =>
        op === "reopen" && target?.title === "Kapalı" ? "Dönem kapalı." : null,
    });
    const lesson = session("2026-11-13T10:00");
    const notClosed = refusal(() => service.attendance.reopen(lesson.id));
    expect([notClosed.code, notClosed.message, notClosed.details]).toEqual([
      "WRONG_STATUS",
      "Bu seansın yoklaması kapatılmamış.",
      { reason: "attendanceNotClosed", status: "planned" },
    ]);
    service.attendance.mark(lesson.id, "ali", "present", "manual");
    service.attendance.enroll(lesson.id, "veli");
    service.attendance.close(lesson.id);
    const before = service.attendance.list(lesson.id);
    const reopened = service.attendance.reopen(lesson.id);
    expect(reopened).toMatchObject({
      status: "planned",
      attendanceClosedAt: null,
    });
    expect(events.at(-1)).toEqual({
      type: "scheduling.attendance.reopened",
      sessionId: lesson.id,
    });
    expect(service.attendance.list(lesson.id)).toEqual(before);
    expect(
      service.plan.board({ from: "2026-11-13", to: "2026-11-13" }).items[0]
        ?.status
    ).toBe("planned");
    expect(service.attendance.close(lesson.id).session.status).toBe("done");

    const locked = session("2026-11-14T10:00", { title: "Kapalı" });
    service.attendance.close(locked.id);
    expect(refusal(() => service.attendance.reopen(locked.id)).code).toBe(
      "PERIOD_LOCKED"
    );
    const cancelled = session("2026-11-15T10:00");
    service.sessions.cancel(cancelled.id, "Tatil");
    expect(
      refusal(() => service.attendance.reopen(cancelled.id)).details?.reason
    ).toBe("sessionCancelled");
  });

  test("overCapacity: a seat in a full lesson, also for one waiting; without it nothing changes", () => {
    const { service, session } = classroom();
    const { attendance } = service;
    const lesson = session("2026-11-13T10:00", { capacity: 1 });
    const over = { overCapacity: true };
    attendance.enroll(lesson.id, "a");
    attendance.enroll(lesson.id, "b", {
      source: "card",
      makeup: true,
      note: "Telafi",
    });
    expect(attendance.enroll(lesson.id, "c").status).toBe("waiting");
    expect(attendance.enroll(lesson.id, "d", over)).toMatchObject({
      status: "enrolled",
      waitlistNo: null,
    });
    expect(
      refusal(() => attendance.enroll(lesson.id, "b")).details?.reason
    ).toBe("alreadyEnrolled");
    // From the waiting list, as they were written there.
    expect(attendance.enroll(lesson.id, "b", over)).toMatchObject({
      status: "enrolled",
      waitlistNo: null,
      source: "card",
      makeup: true,
      note: "Telafi",
    });
    // One who has a seat has it already.
    expect(
      refusal(() => attendance.enroll(lesson.id, "a", over)).details?.reason
    ).toBe("alreadyEnrolled");
    expect(attendance.list(lesson.id).map((row) => row.status)).toEqual([
      "enrolled",
      "enrolled",
      "enrolled",
      "waiting",
    ]);
  });

  test("scenario 6: a 12-hour window, a full lesson, a cancellation 5 hours before is late and the first waiting gets an offer", () => {
    const { service, session, events, setNow } = classroom();
    const lesson = session("2026-11-13T15:00", {
      capacity: 2,
      cancelWindowMin: 720,
    });
    expect(service.attendance.enroll(lesson.id, "a").status).toBe("enrolled");
    service.attendance.enroll(lesson.id, "b", {
      source: "card",
      note: "Telefonla",
    });
    const c = service.attendance.enroll(lesson.id, "c");
    const d = service.attendance.enroll(lesson.id, "d");
    expect([c.status, c.waitlistNo, d.waitlistNo]).toEqual(["waiting", 1, 2]);
    expect(refusal(() => service.attendance.enroll(lesson.id, "a")).code).toBe(
      "WRONG_STATUS"
    );

    // 13 November 10:00 in Istanbul: five hours before.
    setNow("2026-11-13T07:00:00.000Z");
    const late = service.attendance.cancel(lesson.id, "a");
    expect(late.status).toBe("cancelled_late");
    const offered = service.attendance
      .list(lesson.id)
      .find((row) => row.contactId === "c");
    expect(offered?.status).toBe("offered");
    // Five hours left: the offer stands 60 minutes.
    // The test clock moves 1 ms a read, so "now" is a few milliseconds after 10:00.
    expect(afterNow(offered?.offerExpiresAt, "2026-11-13T07:00:00.000Z")).toBe(
      60
    );
    expect(
      events.filter((e) => e.type === "scheduling.attendance.offered")
    ).toHaveLength(1);
    expect(marks(events).at(-1)).toMatchObject({
      status: "cancelled_late",
      rule: { deducts: true, countsForPay: true },
    });

    // The offer runs out; it passes to d.
    setNow("2026-11-13T08:00:01.000Z");
    expect(
      refusal(() => service.attendance.acceptOffer(lesson.id, "c")).code
    ).toBe("WRONG_STATUS");
    const sweep = service.attendance.expireOffers();
    expect(sweep.expired.map((row) => [row.contactId, row.status])).toEqual([
      ["c", "offer_expired"],
    ]);
    expect(sweep.offered.map((row) => row.contactId)).toEqual(["d"]);
    // Within three hours of the start the next offer would stand 15 minutes; d accepts.
    const accepted = service.attendance.acceptOffer(lesson.id, "d");
    expect(accepted).toMatchObject({ status: "enrolled", waitlistNo: null });
    expect(
      refusal(() => service.attendance.acceptOffer(lesson.id, "d")).code
    ).toBe("WRONG_STATUS");
    expect(service.attendance.expireOffers()).toEqual({
      expired: [],
      offered: [],
    });
    // c may enrol again after its offer ran out: the lesson is full, so it waits.
    expect(service.attendance.enroll(lesson.id, "c").status).toBe("waiting");
    // A waiting person who withdraws is on time and frees nothing.
    expect(service.attendance.cancel(lesson.id, "c").status).toBe(
      "cancelled_on_time"
    );
    expect(refusal(() => service.attendance.cancel(lesson.id, "c")).code).toBe(
      "WRONG_STATUS"
    );
    expect(
      refusal(() => service.attendance.cancel(lesson.id, "nobody")).message
    ).toBe("Katılım bulunamadı.");
  });

  test("a short offer close to the start, none after it, and the service's window", () => {
    const { service, session, setNow } = classroom({ cancelWindowMin: 60 });
    const lesson = session("2026-11-13T12:00", { capacity: 1 });
    service.attendance.enroll(lesson.id, "a");
    service.attendance.enroll(lesson.id, "b");
    // 10:30: ninety minutes before; on time by the service's 60-minute window.
    setNow("2026-11-13T07:30:00.000Z");
    expect(service.attendance.cancel(lesson.id, "a").status).toBe(
      "cancelled_on_time"
    );
    const offer = service.attendance
      .list(lesson.id)
      .find((row) => row.contactId === "b");
    expect(afterNow(offer?.offerExpiresAt, "2026-11-13T07:30:00.000Z")).toBe(
      15
    );

    const started = session("2026-11-13T09:00", { capacity: 1 });
    setNow("2026-11-13T05:00:00.000Z");
    service.attendance.enroll(started.id, "x");
    service.attendance.enroll(started.id, "y");
    setNow("2026-11-13T06:30:00.000Z");
    // 09:30: the lesson started; the seat is not offered, and the cancellation is late... with
    // no window it is on time.
    expect(service.attendance.cancel(started.id, "x").status).toBe(
      "cancelled_late"
    );
    expect(
      service.attendance.list(started.id).find((row) => row.contactId === "y")
        ?.status
    ).toBe("waiting");
  });

  test("history, make-up seats (V09) and the engine's seat count", () => {
    const { service, session } = classroom({
      seats: (lesson, rows) =>
        lesson.groupId === "g-full"
          ? 10
          : rows.filter((r) => r.status === "enrolled").length,
    });
    const a = session("2026-11-16T18:00", {
      kind: "group_lesson",
      capacity: 10,
      groupType: "membership.group",
      groupId: "g-1",
    });
    const b = session("2026-11-17T18:00", {
      kind: "group_lesson",
      capacity: 10,
      groupType: "membership.group",
      groupId: "g-full",
    });
    const c = session("2026-11-18T18:00", {
      kind: "group_lesson",
      capacity: 10,
      groupType: "membership.group",
      groupId: "g-2",
    });
    session("2026-11-19T18:00", { kind: "private", capacity: null });
    const slots = service.freeSlots({
      filter: { kind: "group_lesson", groupType: "membership.group" },
      from: "2026-11-16",
      to: "2026-11-22",
    });
    expect(slots.map((slot) => [slot.session.id, slot.seatsLeft])).toEqual([
      [a.id, 10],
      [c.id, 10],
    ]);
    expect(
      service
        .freeSlots({
          filter: {
            groupIds: ["g-2"],
            match: (s) => s.startsAt > "2026-11-17",
          },
          from: "2026-11-16",
          to: "2026-11-22",
        })
        .map((slot) => slot.session.id)
    ).toEqual([c.id]);
    expect(
      service.freeSlots({ from: "2026-11-16", to: "2026-11-22" }).at(-1)
        ?.seatsLeft
    ).toBeNull();
    expect(
      service.freeSlots({
        filter: { exclude: [a.id], seats: 11, branch: null },
        from: "2026-11-16",
        to: "2026-11-22",
      })
    ).toHaveLength(1);
    expect(
      service.freeSlots({
        filter: { resourceId: "none" },
        from: "2026-11-16",
        to: "2026-11-22",
      })
    ).toEqual([]);

    service.attendance.mark(a.id, "ali", "absent", "manual");
    service.attendance.enroll(c.id, "ali", { makeup: true });
    expect(
      service.attendance
        .history({ contactId: "ali" })
        .map((h) => [h.session.id, h.attendance.makeup])
    ).toEqual([
      [a.id, false],
      [c.id, true],
    ]);
    expect(
      service.attendance.history({
        contactId: "ali",
        from: "2026-11-18",
        to: "2026-11-18",
      })
    ).toHaveLength(1);
    expect(b.id).toBeTypeOf("string");
  });

  test("status rules: defaults until the company saves one, under the optimistic lock", () => {
    const { service } = classroom();
    const rules = service.statusRules.list();
    expect(rules).toHaveLength(11);
    expect(rules.find((r) => r.status === "absent")).toMatchObject({
      stored: false,
      id: null,
      notifies: true,
    });
    const saved = service.statusRules.save({
      status: "absent",
      notifyDelayMin: 30,
      grantsMakeup: false,
    });
    expect(saved).toMatchObject({
      stored: true,
      version: 1,
      notifyDelayMin: 30,
      grantsMakeup: false,
      notifies: true,
    });
    const changed = service.statusRules.save({
      status: "absent",
      version: 1,
      notifies: false,
      deducts: false,
      countsAbsence: true,
      countsForPay: false,
    });
    expect(changed).toMatchObject({
      version: 2,
      notifies: false,
      notifyDelayMin: 30,
    });
    expect(() =>
      service.statusRules.save({ status: "absent", notifies: true })
    ).toThrow();
    expect(
      refusal(() => service.statusRules.save({ status: "unknown" as never }))
        .code
    ).toBe("INVALID");
  });

  test("bad marks, a cancelled session and a 30 ms mark", () => {
    const { service, session } = classroom();
    const lesson = session("2026-11-20T10:00");
    expect(
      refusal(() => service.attendance.mark(lesson.id, "", "present", "manual"))
        .code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        service.attendance.mark(lesson.id, "a", "enrolled" as never, "manual")
      ).fields
    ).toEqual([{ field: "status", message: "Yoklamada bu durum seçilemez." }]);
    expect(
      refusal(() =>
        service.attendance.mark(lesson.id, "a", "present", "phone" as never)
      ).code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        service.attendance.enroll(lesson.id, "a", { source: "x" as never })
      ).code
    ).toBe("INVALID");
    // A phone on the local network is no source (no local-network devices, ORTAK §14).
    expect(
      refusal(() =>
        service.attendance.mark(lesson.id, "x", "present", "lan" as never)
      ).fields.map((issue) => issue.field)
    ).toEqual(["source"]);
    // Thirty marks, each well under 30 ms.
    const started = performance.now();
    for (let index = 0; index < 30; index += 1)
      service.attendance.mark(
        lesson.id,
        `student-${String(index)}`,
        "present",
        "card"
      );
    expect((performance.now() - started) / 30).toBeLessThan(30);
    service.sessions.cancel(lesson.id, "Tatil");
    expect(
      refusal(() =>
        service.attendance.mark(lesson.id, "a", "present", "manual")
      ).code
    ).toBe("WRONG_STATUS");
    expect(
      refusal(() =>
        service.attendance.list("0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71")
      ).message
    ).toBe("Seans bulunamadı.");
    expect(NOW).toBeGreaterThan(0);
  });
});
