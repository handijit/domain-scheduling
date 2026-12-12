import { daysBetween } from "@handijitcom/date";

import { MAX_RANGE_DAYS } from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import { collector } from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import fillText from "./fill-text";

/**
 * A stretch asked for (days or wall times, as `startOf` and `endOf` read them): both readable,
 * the end after the start, no longer than `MAX_RANGE_DAYS`.
 */
const validateRange = (
  from: string | null,
  to: string | null,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  if (from === null) c.set("from", texts.date);
  if (to === null) c.set("to", texts.date);
  if (from !== null && to !== null) {
    if (to <= from) c.set("to", texts.endBeforeStart);
    else if (daysBetween(from.slice(0, 10), to.slice(0, 10)) > MAX_RANGE_DAYS)
      c.set("to", fillText(texts.rangeTooLong, { max: MAX_RANGE_DAYS }));
  }
  return c.fields;
};

export default validateRange;
