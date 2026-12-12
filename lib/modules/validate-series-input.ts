import { checkRule } from "@handijitcom/recurrence";

import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  blank,
  checkSessionFields,
  collector,
} from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { SeriesInput } from "../types/inputs";

/**
 * A series' fields to correct: what its sessions are made of, a valid calendar rule with a
 * time of day (`@handijitcom/recurrence`), and a last day when the rule has no end.
 */
const validateSeriesInput = (
  input: SeriesInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  checkSessionFields(c, input, texts);
  const [issue] = checkRule(input.rule);
  const rule = input.rule as {
    frequency?: unknown;
    time?: unknown;
    end?: unknown;
  };
  if (issue !== undefined) c.set("rule", issue.message);
  else if (rule.frequency === undefined) c.set("rule", texts.invalid);
  else if (rule.time === undefined) c.set("rule", texts.timeRequired);
  c.date("until", input.until);
  if (issue === undefined && blank(input.until) && rule.end === undefined)
    c.set("until", texts.untilRequired);
  return c.fields;
};

export default validateSeriesInput;
