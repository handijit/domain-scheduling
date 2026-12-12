import type { ServiceFailure } from "@handijitcom/data";

import SchedulingError from "../core/SchedulingError";
import type { SchedulingErrorCode } from "../types/errors";

/** A `SchedulingError` rebuilt from a failure that crossed a process (data's service client). */
const reviveSchedulingError = (failure: ServiceFailure): SchedulingError =>
  new SchedulingError(failure.message, failure.code as SchedulingErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

export default reviveSchedulingError;
