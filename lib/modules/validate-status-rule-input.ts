import { ATTENDANCE_STATUSES } from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import { collector } from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { StatusRuleInput } from "../types/inputs";

const FLAGS = [
  "deducts",
  "countsAbsence",
  "notifies",
  "grantsMakeup",
  "countsForPay",
] as const;

/** A status rule's fields to correct: a known status, true-or-false flags, a delay. */
const validateStatusRuleInput = (
  input: StatusRuleInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  c.oneOf("status", input.status, ATTENDANCE_STATUSES);
  for (const flag of FLAGS) c.bool(flag, input[flag]);
  c.int("notifyDelayMin", input.notifyDelayMin, 0, 10_080);
  return c.fields;
};

export default validateStatusRuleInput;
