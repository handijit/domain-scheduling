import { HALF_DAY_RULES } from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  blank,
  checkHours,
  collector,
  NOTE_MAX,
} from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { CalendarInput } from "../types/inputs";

const WEEKDAY_KEY = /^[1-7]$/;

/** A working calendar's fields to correct: a name, and each weekday's hours. */
const validateCalendarInput = (
  input: CalendarInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  c.text("name", input.name, { required: true });
  c.text("branch", input.branch, { max: 100 });
  const hours = input.hours as unknown;
  if (typeof hours !== "object" || hours === null || Array.isArray(hours))
    c.set("hours", texts.invalid);
  else
    for (const [day, ranges] of Object.entries(hours)) {
      if (!WEEKDAY_KEY.test(day)) c.set("hours", texts.invalid);
      else checkHours(c, "hours", ranges, texts);
    }
  c.bool("forResources", input.forResources);
  // A calendar only its resources keep is no branch's.
  if (input.forResources === true && !blank(input.branch))
    c.set("branch", texts.invalid);
  c.bool("observeHolidays", input.observeHolidays);
  if (input.halfDays !== undefined)
    c.oneOf("halfDays", input.halfDays, HALF_DAY_RULES);
  c.text("note", input.note, { max: NOTE_MAX });
  return c.fields;
};

export default validateCalendarInput;
