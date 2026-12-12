import { isCalendarDate } from "@handijitcom/data";
import { daysBetween } from "@handijitcom/date";

import { MAX_RANGE_DAYS } from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  blank,
  checkRange,
  collector,
  NOTE_MAX,
} from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { AwayInput } from "../types/inputs";
import fillText from "./fill-text";

/** Marking a resource away: days in order (at most `MAX_RANGE_DAYS`), hours both or none. */
const validateAwayInput = (
  input: AwayInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  c.text("resourceId", input.resourceId, { required: true, max: 100 });
  c.date("from", input.from, true);
  c.date("to", input.to, true);
  if (isCalendarDate(input.from) && isCalendarDate(input.to)) {
    if (input.to < input.from) c.set("to", texts.endBeforeStart);
    else if (daysBetween(input.from, input.to) + 1 > MAX_RANGE_DAYS)
      c.set("to", fillText(texts.rangeTooLong, { max: MAX_RANGE_DAYS }));
  }
  if (!(blank(input.start) && blank(input.end)))
    checkRange(c, "start", input.start, input.end, texts);
  c.text("note", input.note, { max: NOTE_MAX });
  return c.fields;
};

export default validateAwayInput;
