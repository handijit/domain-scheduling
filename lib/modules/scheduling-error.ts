import type { JsonValue } from "@handijitcom/data";

import { REFUSAL_CODES } from "../constants/scheduling.constants";
import type { SchedulingTexts } from "../constants/texts.constants";
import SchedulingError from "../core/SchedulingError";
import toFieldIssues from "../helpers/field-issues.helper";
import type { FieldErrors } from "../types/errors";
import fillText from "./fill-text";

/**
 * A `SchedulingError` for a refusal (`reason`, a sentence of `texts.errors`): its sentence with
 * the values filled in, the code of the refusal (data contract §10), the fields to correct, and
 * `details` with `reason` beside the ones given.
 */
const schedulingError = (
  texts: SchedulingTexts,
  reason: keyof SchedulingTexts["errors"],
  values: Readonly<Record<string, string | number>> = {},
  fields: FieldErrors = {},
  details: Readonly<Record<string, JsonValue>> = {}
): SchedulingError =>
  new SchedulingError(
    fillText(texts.errors[reason], values),
    REFUSAL_CODES[reason],
    {
      fields: toFieldIssues(fields),
      details: { reason, ...details },
    }
  );

export default schedulingError;
