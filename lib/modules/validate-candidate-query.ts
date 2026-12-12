import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import {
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
  if (query.owner !== undefined) {
    const owner = (query.owner ?? {}) as { type?: unknown; id?: unknown };
    c.text("owner", owner.type, { required: true, max: 100 });
    c.text("owner", owner.id, { required: true, max: 100 });
  }
  if (query.record !== undefined) {
    const record = (query.record ?? {}) as Record<string, unknown>;
    for (const field of ["kind", "groupType", "groupId"])
      c.text("record", record[field], { max: 100 });
    c.int("record", record.capacity, 0, 100_000);
  }
  c.bool("all", query.all);
  return c.fields;
};

export default validateCandidateQuery;
