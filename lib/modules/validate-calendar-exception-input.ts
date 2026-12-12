import { HOLIDAY_BEHAVIORS } from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import { blank, checkHours, collector } from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { CalendarExceptionInput } from "../types/inputs";

/** A calendar day's fields to correct: the calendar, the day, its hours, a known behavior. */
const validateCalendarExceptionInput = (
  input: CalendarExceptionInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  if (blank(input.calendarId)) c.set("calendarId", texts.required);
  c.date("date", input.date, true);
  checkHours(c, "hours", input.hours, texts);
  c.text("name", input.name);
  c.bool("halfDay", input.halfDay);
  if (input.behavior !== undefined)
    c.oneOf("behavior", input.behavior, HOLIDAY_BEHAVIORS);
  return c.fields;
};

export default validateCalendarExceptionInput;
