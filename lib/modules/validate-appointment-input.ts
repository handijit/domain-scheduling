import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  blank,
  checkStretch,
  checkUses,
  collector,
  NOTE_MAX,
} from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { AppointmentInput } from "../types/inputs";

/** An appointment's fields to correct: its stretch, its resources and the records it names. */
const validateAppointmentInput = (
  input: AppointmentInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  checkStretch(c, input.startsAt, input.endsAt, texts);
  checkUses(c, input.resources, texts);
  c.text("title", input.title);
  c.text("accountId", input.accountId, { max: 100 });
  if (blank(input.subjectType) !== blank(input.subjectId))
    c.set("subjectId", texts.required);
  c.text("subjectType", input.subjectType, { max: 100 });
  c.text("subjectId", input.subjectId, { max: 100 });
  c.text("branch", input.branch, { max: 100 });
  c.text("note", input.note, { max: NOTE_MAX });
  return c.fields;
};

export default validateAppointmentInput;
