import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import { checkSessionFields, collector } from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { SessionInput } from "../types/inputs";

/** A session's fields to correct: its start and what it is made of. */
const validateSessionInput = (
  input: SessionInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  c.wall("startsAt", input.startsAt);
  checkSessionFields(c, input, texts);
  return c.fields;
};

export default validateSessionInput;
