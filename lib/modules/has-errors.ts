import type { FieldErrors } from "../types/errors";

/** Whether a check found anything. */
const hasErrors = (fields: FieldErrors): boolean =>
  Object.values(fields).some((message) => message !== undefined);

export default hasErrors;
