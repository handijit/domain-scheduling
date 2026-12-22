import type { AttendanceStatus } from "@handijitcom/domain-scheduling";

import type { Context } from "./context";
import { SCHEDULING_TABLES } from "./tables";

/** What a move did. */
type SubjectMove = {
  /** References moved to the record that stays. */
  readonly moved: number;
  /** Attendances removed (soft delete): both cards were on one session. */
  readonly merged: number;
};

/** The service's face for merged records. */
type SubjectMover = {
  /**
   * Moves everything this module keeps about one record to another, when the two became one. Call
   * it inside the merge: from domain-party's `onContactMerge` with `party.contact`, from
   * `onAccountMerge` with `party.account`. Each moved row is journaled and keeps its version, as
   * data's `mergeRecords` does.
   * Of two places on one session one stays: what the roll call marked before a
   * seat, a seat before the waiting list, a cancellation last.
   */
  readonly moveSubject: (
    type: string,
    fromId: string,
    toId: string,
    reason?: string | null
  ) => SubjectMove;
};

/**
 * Every column naming another module's record; `named` is its type in SQL: each
 * `<role>_type` + `<role>_id` pair of the tables' declarations, and the columns whose name alone
 * says the type.
 */
const REFERENCES = [
  ...Object.values(SCHEDULING_TABLES)
    // Derived from the appointments, sessions and plan entries that own it; never a card's.
    .filter((table) => table !== SCHEDULING_TABLES.allocation)
    .flatMap((table) =>
      Object.keys(table.columns).flatMap((column) => {
        const typeColumn = column.replace(/_id$/, "_type");
        return typeColumn !== column && typeColumn in table.columns
          ? [{ table: table.name, column, named: typeColumn }]
          : [];
      })
    ),
  {
    table: "scheduling_appointment",
    column: "account_id",
    named: "'party.account'",
  },
  {
    table: "scheduling_attendance",
    column: "contact_id",
    named: "'party.contact'",
  },
];

/** Which of one person's two attendances says more, first to last. */
const WEIGHT: Readonly<Record<AttendanceStatus, number>> = {
  present: 0,
  late: 1,
  absent: 2,
  excused: 3,
  sick: 4,
  enrolled: 5,
  offered: 6,
  waiting: 7,
  cancelled_late: 8,
  cancelled_on_time: 9,
  offer_expired: 10,
};

const createSubjectMover = (ctx: Context): SubjectMover => ({
  moveSubject: (type, fromId, toId, reason = null) =>
    ctx.data.transaction(() => {
      if (fromId === toId)
        throw new TypeError("moveSubject: a record cannot be moved to itself");
      const rewrite = (
        table: string,
        id: string,
        column: string,
        from: string,
        to: string
      ): void => {
        ctx.data.db
          .prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`)
          .run(to, id);
        ctx.data.journal.append({
          table,
          rowId: id,
          op: "update",
          version: null,
          changes: { [column]: [from, to] },
          reason,
        });
      };
      let merged = 0;
      if (type === "party.contact")
        for (const gone of ctx.stores.attendance.list({
          where: "contact_id = ?",
          params: [fromId],
          deleted: "include",
        })) {
          const key = `${gone.session_id as string}|${toId}`;
          const [kept] =
            gone.deleted_at === null
              ? ctx.stores.attendance.list({
                  where: "attendance_key = ?",
                  params: [key],
                })
              : [];
          if (kept !== undefined) {
            const loser =
              WEIGHT[gone.status as AttendanceStatus] <
              WEIGHT[kept.status as AttendanceStatus]
                ? kept
                : gone;
            ctx.stores.attendance.remove(
              loser.id as string,
              loser.version as number,
              { reason }
            );
            merged += 1;
          }
          rewrite(
            "scheduling_attendance",
            gone.id as string,
            "attendance_key",
            gone.attendance_key as string,
            key
          );
        }
      let moved = 0;
      for (const { table, column, named } of REFERENCES) {
        const rows = ctx.data.db
          .prepare(
            `SELECT id FROM ${table} WHERE ${column} = ? AND ${named} = ?`
          )
          .all(fromId, type) as { id: string }[];
        for (const { id } of rows) rewrite(table, id, column, fromId, toId);
        moved += rows.length;
      }
      return { moved, merged };
    }),
});

export { createSubjectMover };
export type { SubjectMove, SubjectMover };
