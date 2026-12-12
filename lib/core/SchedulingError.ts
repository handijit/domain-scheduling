import { ServiceError } from "@handijitcom/data";
import type { ServiceErrorOptions } from "@handijitcom/data";

import type { SchedulingErrorCode } from "../types/errors";

/**
 * A refusal with a sentence for the user (`message`, Turkish by default, from the program's
 * texts), a `code` (data contract §10), the fields to correct and its `details`: the refusal's
 * `reason`, the conflicts of a `CONFLICT`, the status of a `WRONG_STATUS`. It is
 * `@handijitcom/data`'s `ServiceError`, so the data process's bridge carries it to a screen with its
 * class, code, fields and details. A programmer's mistake (a wrong type, a missing hook) is a
 * `TypeError` instead.
 */
class SchedulingError extends ServiceError<SchedulingErrorCode> {
  constructor(
    message: string,
    code: SchedulingErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "SchedulingError";
  }
}

export default SchedulingError;
