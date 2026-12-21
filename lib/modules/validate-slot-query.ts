import { daysBetween } from "@handijitcom/date";

import {
  MAX_DURATION_MIN,
  MAX_PREP_MIN,
  MAX_SLOT_DAYS,
  MAX_SLOTS,
} from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  checkRecord,
  checkRef,
  checkStretch,
  collector,
  isTextList,
} from "../helpers/validation.helper";
import type { Collector, Fields } from "../helpers/validation.helper";
import { MINUTES_PER_DAY } from "../helpers/wall-time.helper";
import type { FieldErrors } from "../types/errors";
import type { SlotNeed, SlotQuery, SlotStep } from "../types/inputs";
import endOf from "./end-of";
import fillText from "./fill-text";
import startOf from "./start-of";
import validateRange from "./validate-range";

/** The most steps of one booking, and the most needs of one step. */
const MAX_STEPS = 20;
const MAX_NEEDS = 10;

const checkNeed = (c: Collector, need: SlotNeed, texts: Fields): void => {
  const { resourceIds, kind, skills } = need;
  if (resourceIds === undefined && kind === undefined && !skills?.length)
    c.set("steps", texts.slotNeed);
  if (
    (resourceIds !== undefined && !isTextList(resourceIds, 500)) ||
    (skills !== undefined && !isTextList(skills, 50))
  )
    c.set("steps", texts.slotNeed);
  if (kind !== undefined) c.key("steps", kind);
  c.text("steps", need.as, { max: 100 });
  c.int("steps", need.quantity, 1, 100_000);
  c.int("steps", need.prepMin, 0, MAX_PREP_MIN);
};

const checkSteps = (c: Collector, given: unknown, texts: Fields): void => {
  const steps = (Array.isArray(given) ? given : []) as (SlotStep | null)[];
  let total = 0;
  let needed = 0;
  for (const step of steps) {
    const needs = step?.needs as unknown;
    if (!Array.isArray(needs) || needs.length > MAX_NEEDS) {
      c.set("steps", texts.slotSteps);
      return;
    }
    const { minutes, holdsCustomer } = step as SlotStep;
    c.int("steps", minutes, 1, MAX_DURATION_MIN, true);
    c.bool("steps", holdsCustomer);
    total += minutes;
    needed += needs.length;
    const names = needs.flatMap((need: SlotNeed | null) => need?.as ?? []);
    // One resource cannot serve two needs of the same step.
    if (new Set(names).size !== names.length) c.set("steps", texts.invalid);
    for (const need of needs as (SlotNeed | null)[])
      checkNeed(c, need ?? {}, texts);
  }
  if (needed === 0 || steps.length > MAX_STEPS) c.set("steps", texts.slotSteps);
  if (total > MAX_DURATION_MIN)
    c.set("steps", fillText(texts.tooLongDuration, { max: MAX_DURATION_MIN }));
};

/** A slot search's fields to correct: its steps and their needs, its days, grid and limit. */
const validateSlotQuery = (
  query: SlotQuery,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  checkSteps(c, query.steps, texts);
  const from = startOf(query.from);
  const to = endOf(query.to);
  for (const [field, message] of Object.entries(validateRange(from, to, texts)))
    c.set(field, message as string);
  if (
    from !== null &&
    to !== null &&
    daysBetween(from.slice(0, 10), to.slice(0, 10)) > MAX_SLOT_DAYS
  )
    c.set("to", fillText(texts.rangeTooLong, { max: MAX_SLOT_DAYS }));
  c.int("gridMin", query.gridMin, 1, MINUTES_PER_DAY);
  if (MINUTES_PER_DAY % (query.gridMin ?? 1) !== 0)
    c.set("gridMin", texts.slotGrid);
  c.int("limit", query.limit, 1, MAX_SLOTS);
  c.text("branch", query.branch, { max: 100 });
  if (query.preferred !== undefined && !isTextList(query.preferred, 500))
    c.set("preferred", texts.invalid);
  for (const minutes of Object.values(query.resourcePrepMin ?? {}))
    c.int("resourcePrepMin", minutes, 0, MAX_PREP_MIN);
  const busy = (query.customerBusy ?? []) as unknown;
  if (!Array.isArray(busy) || busy.length > 1_000)
    c.set("customerBusy", texts.invalid);
  else
    for (const stretch of busy as ({
      startsAt?: unknown;
      endsAt?: unknown;
    } | null)[]) {
      const each = collector(texts);
      checkStretch(each, stretch?.startsAt, stretch?.endsAt, texts);
      const [message] = Object.values(each.fields);
      if (message !== undefined) c.set("customerBusy", message);
    }
  if (query.group !== undefined) checkRef(c, "group", query.group);
  if (query.owner !== undefined) checkRef(c, "owner", query.owner);
  if (query.record !== undefined) checkRecord(c, query.record);
  return c.fields;
};

export default validateSlotQuery;
