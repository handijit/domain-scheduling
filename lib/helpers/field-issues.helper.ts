import type { FieldIssue } from "@handijitcom/data";

import type { FieldErrors } from "../types/errors";

/** A form's field errors as the issues a `ServiceError` carries, in the form's order. */
const toFieldIssues = (fields: FieldErrors): FieldIssue[] =>
  Object.entries(fields).flatMap(([field, message]) =>
    message === undefined ? [] : [{ field, message }]
  );

export default toFieldIssues;
