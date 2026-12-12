import { RESOURCE_STATUSES } from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  blank,
  collector,
  isText,
  NOTE_MAX,
} from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { ResourceInput } from "../types/inputs";

/** A resource's fields to correct (empty when it is valid). */
const validateResourceInput = (
  input: ResourceInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  c.key("kind", input.kind);
  c.text("name", input.name, { required: true });
  c.text("code", input.code, { max: 50 });
  if (blank(input.subjectType) !== blank(input.subjectId))
    c.set("subjectId", texts.required);
  c.text("subjectType", input.subjectType, { max: 100 });
  c.text("subjectId", input.subjectId, { max: 100 });
  if (
    input.skills !== undefined &&
    (!Array.isArray(input.skills) ||
      input.skills.length > 50 ||
      !input.skills.every(
        (skill) => isText(skill) && skill.trim() !== "" && skill.length <= 100
      ))
  )
    c.set("skills", texts.invalid);
  if (input.status !== undefined)
    c.oneOf("status", input.status, RESOURCE_STATUSES);
  c.text("branch", input.branch, { max: 100 });
  c.text("region", input.region, { max: 100 });
  c.text("calendarId", input.calendarId, { max: 100 });
  c.int("dailyCapacityMin", input.dailyCapacityMin, 1, 1440);
  if (
    input.attributes !== undefined &&
    (typeof input.attributes !== "object" ||
      input.attributes === null ||
      Array.isArray(input.attributes))
  )
    c.set("attributes", texts.invalid);
  c.int("sortOrder", input.sortOrder, -1_000_000, 1_000_000);
  c.text("note", input.note, { max: NOTE_MAX });
  return c.fields;
};

export default validateResourceInput;
