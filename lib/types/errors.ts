import type { SchedulingTexts } from "../constants/texts.constants";

/**
 * Why an operation was refused (data contract §10):
 *
 * - `INVALID`: an input to correct (`fields` names each one), a resource kind no one registered,
 *   a countable kind without its count, a day outside the public holiday calendar, a second
 *   calendar for a branch.
 * - `NOT_FOUND`: no such record, or the record a resource points at is gone.
 * - `CONFLICT`: the record meets other records, closed hours, an absence, a broken resource or a
 *   sector constraint (`details.conflicts`); an override with a reason lets it through.
 * - `WRONG_STATUS`: the record does not take this operation in its state (a cancelled session, a
 *   closed roll call, an offer that ran out; `details.status` where there is one).
 * - `BLOCKED`: something stands on the record (a session with participants), or a question the
 *   user answers (a past day; `details.accept` names the yes).
 * - `LIMIT_REACHED`: a series would write more sessions than one call takes.
 * - `PERIOD_LOCKED`: the program's write guard refused it (a closed period), with its sentence.
 *
 * `details.reason` names the refusal (`SchedulingRefusal`). A stale `version` is data's
 * `VERSION_CONFLICT`.
 */
type SchedulingErrorCode =
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "WRONG_STATUS"
  | "BLOCKED"
  | "LIMIT_REACHED"
  | "PERIOD_LOCKED";

/** The refusal behind an error, in its `details.reason`: a sentence of `SCHEDULING_TEXTS.errors`, or the guard's. */
type SchedulingRefusal = keyof SchedulingTexts["errors"] | "periodLocked";

/** The field errors of a form: field name to the sentence shown under it. */
type FieldErrors = Partial<Record<string, string>>;

export type { FieldErrors, SchedulingErrorCode, SchedulingRefusal };
