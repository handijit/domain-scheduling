import { MAX_PREP_MIN } from "../constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
  checkRecord,
  checkRef,
  checkStretch,
  collector,
  isTextList,
} from "../helpers/validation.helper";
import type { Fields } from "../helpers/validation.helper";
import type { FieldErrors } from "../types/errors";
import type { CandidateQuery } from "../types/inputs";

/** Asking for candidates: a stretch, and the filters each of its own type. */
const validateCandidateQuery = (
  query: CandidateQuery,
  texts: Fields = SCHEDULING_TEXTS.fields
): FieldErrors => {
  const c = collector(texts);
  checkStretch(c, query.startsAt, query.endsAt, texts);
  if (query.kind !== undefined) c.key("kind", query.kind);
  if (query.skills !== undefined && !isTextList(query.skills, 50))
    c.set("skills", texts.invalid);
  c.text("branch", query.branch, { max: 100 });
  c.text("region", query.region, { max: 100 });
  if (query.resourceIds !== undefined && !isTextList(query.resourceIds, 500))
    c.set("resourceIds", texts.invalid);
  c.int("quantity", query.quantity, 1, 100_000);
  c.int("prepMin", query.prepMin, 0, MAX_PREP_MIN);
  if (query.owner !== undefined) checkRef(c, "owner", query.owner);
  if (query.record !== undefined) checkRecord(c, query.record);
  c.bool("all", query.all);
  return c.fields;
};

export default validateCandidateQuery;
