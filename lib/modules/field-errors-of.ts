import type { FieldIssue } from "@handijitcom/data";

import type { FieldErrors } from "../types/errors";

/** A refusal's issues as a form reads them: field name to its sentence (the first one wins). */
const fieldErrorsOf = (issues: readonly FieldIssue[]): FieldErrors => {
  const fields: FieldErrors = {};
  for (const { field, message } of issues) fields[field] ??= message;
  return fields;
};

export default fieldErrorsOf;
