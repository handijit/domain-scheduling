import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  checkStretch,
  checkUses,
  collector,
  NOTE_MAX,
} from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { PlanInput } from "../types/inputs";

/** A plan entry's fields to correct: the engine's record, the stretch and the resources. */
const validatePlanInput = (
  input: PlanInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  c.text("ownerType", input.ownerType, { required: true, max: 100 });
  c.text("ownerId", input.ownerId, { required: true, max: 100 });
  c.text("title", input.title);
  checkStretch(c, input.startsAt, input.endsAt, texts);
  checkUses(c, input.resources, texts);
  c.text("branch", input.branch, { max: 100 });
  c.text("note", input.note, { max: NOTE_MAX });
  return c.fields;
};

export default validatePlanInput;
