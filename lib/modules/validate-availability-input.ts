import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  blank,
  checkRange,
  collector,
  isText,
  NOTE_MAX,
} from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { AvailabilityInput } from "../types/inputs";

/**
 * An availability row's fields to correct: a weekday or a day (not both), open hours, and a
 * closed row only on a day.
 */
const validateAvailabilityInput = (
  input: AvailabilityInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  if (blank(input.resourceId)) c.set("resourceId", texts.required);
  const weekly = input.weekday !== undefined && input.weekday !== null;
  const dated = input.date !== undefined && input.date !== null;
  if (weekly === dated) c.set("weekday", texts.weekdayOrDate);
  c.int("weekday", input.weekday, 1, 7);
  c.date("date", input.date);
  c.bool("available", input.available);
  const available = input.available ?? true;
  const withHours = !(blank(input.start) && blank(input.end));
  if (weekly && !available) c.set("available", texts.invalid);
  if (withHours || available)
    checkRange(c, "start", input.start, input.end, texts);
  c.date("validFrom", input.validFrom);
  c.date("validTo", input.validTo);
  if (
    dated &&
    ((input.validFrom ?? null) !== null || (input.validTo ?? null) !== null)
  )
    c.set("validFrom", texts.invalid);
  if (
    isText(input.validFrom) &&
    isText(input.validTo) &&
    input.validTo < input.validFrom
  )
    c.set("validTo", texts.endBeforeStart);
  c.text("note", input.note, { max: NOTE_MAX });
  return c.fields;
};

export default validateAvailabilityInput;
