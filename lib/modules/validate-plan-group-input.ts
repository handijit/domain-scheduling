import { MAX_GROUP_ENTRIES } from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import { checkRef, collector } from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { PlanGroupInput, PlanInput } from "../types/inputs";
import fillText from "./fill-text";
import validatePlanInput from "./validate-plan-input";

/**
 * A group of plan entries' fields to correct: the group's record, and each entry's fields as
 * `entries.<index>.<field>`. An entry may hold no resource; an id is named once.
 */
const validatePlanGroupInput = (
  input: PlanGroupInput,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  checkRef(c, "group", input.group);
  const entries = input.entries as unknown;
  if (!Array.isArray(entries)) c.set("entries", texts.invalid);
  else if (entries.length > MAX_GROUP_ENTRIES)
    c.set("entries", fillText(texts.groupEntries, { max: MAX_GROUP_ENTRIES }));
  else {
    const ids = new Set<string>();
    for (const [index, each] of (entries as (PlanInput | null)[]).entries()) {
      const entry = each ?? ({} as PlanInput);
      const errors = validatePlanInput(entry, texts);
      if (Array.isArray(entry.resources) && entry.resources.length === 0)
        delete errors.resources;
      for (const [field, message] of Object.entries(errors))
        c.set(`entries.${index}.${field}`, message as string);
      if (entry.id === undefined) continue;
      if (ids.has(entry.id)) c.set(`entries.${index}.id`, texts.invalid);
      ids.add(entry.id);
    }
  }
  return c.fields;
};

export default validatePlanGroupInput;
