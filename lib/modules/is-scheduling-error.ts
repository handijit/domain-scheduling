import { isServiceError } from "@handijitcom/data";

import type SchedulingError from "../core/SchedulingError";

/** True for a `SchedulingError`, also one from another copy of this package or another process. */
const isSchedulingError = (value: unknown): value is SchedulingError =>
  isServiceError(value, "SchedulingError");

export default isSchedulingError;
