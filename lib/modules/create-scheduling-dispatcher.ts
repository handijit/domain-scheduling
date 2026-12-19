import { createServiceDispatcher } from "@handijitcom/data";
import type { ServiceDispatcher } from "@handijitcom/data";

import {
  SCHEDULING_API_METHODS,
  SCHEDULING_WRITE_METHODS,
} from "../constants/bridge.constants";
import type {
  AnyFunction,
  SchedulingApi,
  SchedulingMethod,
} from "../types/api";
import flattenSchedulingApi from "./flatten-scheduling-api";

/** Options of `createSchedulingDispatcher`. */
type SchedulingDispatcherOptions = {
  /** Whether writes are refused now (a license that is revoked, expired or released); default never. */
  readOnly?: () => boolean;
};

/**
 * The data process's half: answers a `SchedulingClient`'s calls with the service, refuses the
 * writes while `readOnly()` is true, and sends every refusal as plain data so its code, fields
 * and details cross the process.
 */
const createSchedulingDispatcher = (
  service: SchedulingApi,
  { readOnly }: SchedulingDispatcherOptions = {}
): ServiceDispatcher =>
  createServiceDispatcher<
    Record<SchedulingMethod, AnyFunction>,
    SchedulingMethod,
    undefined
  >({
    methods: SCHEDULING_API_METHODS,
    service: flattenSchedulingApi(service),
    writes: SCHEDULING_WRITE_METHODS,
    ...(readOnly === undefined ? {} : { readOnly }),
  });

export type { SchedulingDispatcherOptions };
export default createSchedulingDispatcher;
