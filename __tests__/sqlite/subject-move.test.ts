import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";
import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import { describe, expect, test } from "vitest";

import { setup } from "../support/scheduling";

// Two cards of domain-party become one: what this module keeps about them follows, inside the
// merge's own transaction.

/** The module beside the real cards, wired as a program does; `refuse` stops a merge at its end. */
const open = (refuse = false) => {
  const w = setup();
  migratePartySchema(w.db);
  const { moveSubject } = w.service;
  const party = createPartyStore(w.data, {
    onContactMerge: (from, to) => {
      moveSubject("party.contact", from, to, "Aynı kişi");
    },
    onAccountMerge: (from, to) => {
      moveSubject("party.account", from, to);
      if (refuse) throw new Error("refused at the end");
    },
  });
  const card = (name: string) => {
    const contact = party.contacts.save({ kind: "customer", name }).id;
    return { contact, account: party.accounts.ensure(contact).id };
  };
  type Card = ReturnType<typeof card>;
  const merge = (keep: Card, gone: Card) =>
    party.contacts.merge({
      keepId: keep.contact,
      mergeId: gone.contact,
      mergeVersion: party.contacts.get(gone.contact)?.version as number,
    });
  return { ...w, party, card, merge };
};

/** Real records naming a card and its account. */
const fill = (
  w: ReturnType<typeof open>,
  { contact, account }: { contact: string; account: string }
): void => {
  const teacher = w.resource("Ayşe");
  const lesson = w.service.sessions.save({
    kind: "group_lesson",
    startsAt: "2026-11-20T15:00",
    durationMin: 60,
    resources: [{ resourceId: teacher }],
  });
  w.service.attendance.enroll(lesson.id, contact);
  w.service.appointments.save({
    startsAt: "2026-11-21T10:00",
    endsAt: "2026-11-21T11:00",
    resources: [{ resourceId: teacher }],
    accountId: account,
    subjectType: "party.contact",
    subjectId: contact,
  });
};

describe("moveSubject", () => {
  test("no column of the module is left on the card that went", () => {
    const w = open();
    const { checked, problems } = auditPartyMerge({
      data: w.data,
      party: w.party,
      exempt: {
        "scheduling_allocation.owner_id":
          "derived; an appointment, a session or a plan entry",
      },
    });
    expect(checked).not.toEqual([]);
    expect(problems).toEqual([]);
  });

  test("moves real records in the merge and journals each", () => {
    const w = open();
    const [keep, gone] = [w.card("Ali Yılmaz"), w.card("Ali Yilmaz")];
    fill(w, gone);
    const named = () =>
      [gone.contact, gone.account]
        .flatMap((id) => findPartyReferences(w.db, id))
        .filter((column) => !column.startsWith("party_"));
    expect(named()).not.toEqual([]);
    w.merge(keep, gone);
    expect(named()).toEqual([]);
    expect(w.data.journal.verify().ok).toBe(true);
  });

  test("a merge refused at its end leaves every row where it was", () => {
    const w = open(true);
    const [keep, gone] = [w.card("Ali Yılmaz"), w.card("Ali Yilmaz")];
    fill(w, gone);
    const named = () =>
      [gone.contact, gone.account, keep.contact, keep.account].map((id) =>
        findPartyReferences(w.db, id)
      );
    const before = named();
    expect(() => w.merge(keep, gone)).toThrow("refused at the end");
    expect(named()).toEqual(before);
  });

  test("refuses to move a record to itself", () => {
    const w = open();
    expect(() => w.service.moveSubject("party.contact", "a", "a")).toThrow(
      TypeError
    );
  });

  test.each([
    ["the seat", "waiting", "enrolled"],
    ["the seat", "enrolled", "waiting"],
  ] as const)(
    "one lesson keeps one attendance, %s before the queue (%s, %s)",
    (_what, mine, other) => {
      const w = open();
      const [keep, gone] = [w.card("Ali"), w.card("Ali Y.")];
      const lesson = w.service.sessions.save({
        kind: "group_lesson",
        startsAt: "2026-11-20T15:00",
        durationMin: 60,
        capacity: 1,
        resources: [{ resourceId: w.resource("Ayşe") }],
      });
      const order = mine === "enrolled" ? [keep, gone] : [gone, keep];
      for (const card of order)
        w.service.attendance.enroll(lesson.id, card.contact);
      void other;
      w.merge(keep, gone);
      expect(
        w.service.attendance
          .list(lesson.id)
          .map((row) => [row.contactId, row.status])
      ).toEqual([[keep.contact, "enrolled"]]);
      expect(findPartyReferences(w.db, gone.contact)).toEqual([]);
    }
  );

  test("a removed attendance follows too, and leaves the kept one alone", () => {
    const w = open();
    const [keep, gone] = [w.card("Ali"), w.card("Ali Y.")];
    const lesson = w.service.sessions.save({
      kind: "group_lesson",
      startsAt: "2026-11-20T15:00",
      durationMin: 60,
      resources: [{ resourceId: w.resource("Ayşe") }],
    });
    for (const card of [keep, gone])
      w.service.attendance.enroll(lesson.id, card.contact);
    w.db
      .prepare(
        "UPDATE scheduling_attendance SET deleted_at = created_at WHERE contact_id = ?"
      )
      .run(gone.contact);
    w.merge(keep, gone);
    expect(w.service.attendance.list(lesson.id)).toHaveLength(1);
    expect(
      w.db
        .prepare(
          "SELECT count(*) AS n FROM scheduling_attendance WHERE contact_id = ?"
        )
        .get(keep.contact)
    ).toEqual({ n: 2 });
  });
});
