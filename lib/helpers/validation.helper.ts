import { isCalendarDate } from "@handijitcom/data";
import { isTimeOfDay } from "@handijitcom/date";

import {
  MAX_DURATION_MIN,
  MAX_STRETCH_DAYS,
  MAX_PREP_MIN,
} from "../constants/scheduling.constants";
import type { SchedulingTexts } from "../constants/texts.constants";
import fillText from "../modules/fill-text";
import isWallTime from "../modules/is-wall-time";
import minutesBetween from "../modules/minutes-between";
import type { FieldErrors } from "../types/errors";
import type { ResourceUseInput, SessionFieldsInput } from "../types/inputs";
import { endMinutesOf, minutesOf } from "./wall-time.helper";

// The building blocks of the input checks: each check collects the fields to correct with a
// Turkish sentence (the first finding of a field stays). A screen runs the checks before it
// calls the service; the service runs them again.

/** The sentences under the fields. */
type Fields = SchedulingTexts["fields"];

/** The longest name or title. */
const NAME_MAX = 200;
/** The longest note. */
const NOTE_MAX = 2000;
/** A key: lower snake case, as a value list holds it. */
const KEY = /^[a-z][a-z0-9_]{0,39}$/;

const isText = (value: unknown): value is string => typeof value === "string";

/** Nothing given: missing, null or only white space. */
const blank = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (isText(value) && value.trim() === "");

/** A check under way: its findings, and the checks of one field each. */
type Collector = {
  readonly fields: FieldErrors;
  readonly set: (field: string, message: string) => void;
  readonly text: (
    field: string,
    value: unknown,
    options?: { required?: boolean; max?: number }
  ) => void;
  readonly key: (field: string, value: unknown) => void;
  readonly int: (
    field: string,
    value: unknown,
    min: number,
    max: number,
    required?: boolean
  ) => void;
  readonly date: (field: string, value: unknown, required?: boolean) => void;
  readonly wall: (field: string, value: unknown) => void;
  readonly oneOf: (
    field: string,
    value: unknown,
    values: readonly string[]
  ) => void;
  readonly bool: (field: string, value: unknown) => void;
};

/** A check that collects its findings field by field (the first finding of a field stays). */
const collector = (texts: Fields): Collector => {
  const fields: FieldErrors = {};
  const set = (field: string, message: string): void => {
    fields[field] ??= message;
  };
  return {
    fields,
    set,
    text: (
      field: string,
      value: unknown,
      { required = false, max = NAME_MAX } = {}
    ): void => {
      if (blank(value)) {
        if (required) set(field, texts.required);
      } else if (!isText(value)) set(field, texts.invalid);
      else if (value.length > max) set(field, fillText(texts.tooLong, { max }));
    },
    key: (field: string, value: unknown): void => {
      if (!isText(value) || !KEY.test(value)) set(field, texts.invalid);
    },
    int: (
      field: string,
      value: unknown,
      min: number,
      max: number,
      required = false
    ): void => {
      if (value === undefined || value === null) {
        if (required) set(field, texts.required);
      } else if (
        !Number.isSafeInteger(value) ||
        (value as number) < min ||
        (value as number) > max
      )
        set(field, fillText(texts.wholeNumber, { min, max }));
    },
    date: (field: string, value: unknown, required = false): void => {
      if (value === undefined || value === null) {
        if (required) set(field, texts.required);
      } else if (!isCalendarDate(value)) set(field, texts.date);
    },
    wall: (field: string, value: unknown): void => {
      if (!isWallTime(value)) set(field, texts.wallTime);
    },
    oneOf: (field: string, value: unknown, values: readonly string[]): void => {
      if (!values.includes(value as string)) set(field, texts.invalid);
    },
    bool: (field: string, value: unknown): void => {
      if (value !== undefined && typeof value !== "boolean")
        set(field, texts.invalid);
    },
  };
};

/** A range of times of day: both given, the end after the start (`00:00` is midnight). */
const checkRange = (
  c: Collector,
  field: string,
  start: unknown,
  end: unknown,
  fields: Fields
): void => {
  if (!isTimeOfDay(start) || !isTimeOfDay(end)) c.set(field, fields.time);
  else if (endMinutesOf(end as string) <= minutesOf(start as string))
    c.set(field, fields.endBeforeStart);
};

/** A list of short texts (skills, ids): an array of at most `max` non-blank strings. */
const isTextList = (value: unknown, max: number): boolean =>
  Array.isArray(value) &&
  value.length <= max &&
  value.every(
    (each) => isText(each) && each.trim() !== "" && each.length <= 100
  );

/**
 * The resources of a record: at least one (or none, when `mayBeEmpty`), each once, a whole
 * quantity and a preparation of at most a day.
 */
const checkUses = (
  c: Collector,
  uses: unknown,
  fields: Fields,
  { mayBeEmpty = false }: { mayBeEmpty?: boolean } = {}
): void => {
  const list = Array.isArray(uses) ? (uses as unknown[]) : null;
  const ids = (list ?? []).map(
    (use) => (use as ResourceUseInput | null)?.resourceId
  );
  if (
    list === null ||
    (list.length === 0 && !mayBeEmpty) ||
    list.length > 50 ||
    !ids.every(isText) ||
    new Set(ids).size !== ids.length
  )
    c.set("resources", fields.resources);
  else
    for (const use of list as ResourceUseInput[]) {
      c.int("resources", use.quantity, 1, 100_000);
      c.int("resources", use.prepMin, 0, MAX_PREP_MIN);
    }
};

/** A record named by its type and id. */
const checkRef = (c: Collector, field: string, value: unknown): void => {
  const ref = (value ?? {}) as { type?: unknown; id?: unknown };
  c.text(field, ref.type, { required: true, max: 100 });
  c.text(field, ref.id, { required: true, max: 100 });
};

/** The record a search is for, as the sector constraints see it. */
const checkRecord = (c: Collector, value: unknown): void => {
  const record = (value ?? {}) as Record<string, unknown>;
  for (const field of ["kind", "groupType", "groupId"])
    c.text("record", record[field], { max: 100 });
  c.int("record", record.capacity, 0, 100_000);
};

/** A stretch of wall time no longer than the module allows. */
const checkStretch = (
  c: Collector,
  startsAt: unknown,
  endsAt: unknown,
  fields: Fields
): void => {
  c.wall("startsAt", startsAt);
  c.wall("endsAt", endsAt);
  if (isWallTime(startsAt) && isWallTime(endsAt)) {
    const minutes = minutesBetween(startsAt, endsAt);
    if (minutes <= 0) c.set("endsAt", fields.endBeforeStart);
    else if (minutes > MAX_STRETCH_DAYS * 1440)
      c.set(
        "endsAt",
        fillText(fields.tooLongStretch, { max: MAX_STRETCH_DAYS })
      );
  }
};

/** The ranges of a day's hours. */
const checkHours = (
  c: Collector,
  field: string,
  hours: unknown,
  texts: Fields
): void => {
  if (!Array.isArray(hours) || hours.length > 12) {
    c.set(field, texts.invalid);
    return;
  }
  for (const range of hours as unknown[]) {
    const { start, end } = (range ?? {}) as { start?: unknown; end?: unknown };
    checkRange(c, field, start, end, texts);
  }
};

/** What a session and a series share. */
const checkSessionFields = (
  c: Collector,
  input: SessionFieldsInput,
  texts: Fields
): void => {
  c.key("kind", input.kind);
  c.text("title", input.title);
  if (blank(input.groupType) !== blank(input.groupId))
    c.set("groupId", texts.required);
  c.text("groupType", input.groupType, { max: 100 });
  c.text("groupId", input.groupId, { max: 100 });
  c.text("groupName", input.groupName);
  c.int("durationMin", input.durationMin, 1, MAX_DURATION_MIN, true);
  c.int("capacity", input.capacity, 0, 100_000);
  c.text("branch", input.branch, { max: 100 });
  checkUses(c, input.resources, texts);
  c.int("cancelWindowMin", input.cancelWindowMin, 0, 525_600);
  c.text("note", input.note, { max: NOTE_MAX });
};

export {
  blank,
  checkHours,
  checkRange,
  checkRecord,
  checkRef,
  checkSessionFields,
  checkStretch,
  checkUses,
  collector,
  isText,
  isTextList,
  NOTE_MAX,
};
export type { Collector, Fields };
