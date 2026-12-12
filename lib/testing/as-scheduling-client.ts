import { createLocalClient } from "@handijitcom/data";
import {
  flattenSchedulingApi,
  nestSchedulingClient,
  SCHEDULING_API_METHODS,
  SCHEDULING_ERROR_REVIVERS,
  SCHEDULING_WRITE_METHODS,
} from "@handijitcom/domain-scheduling";
import type {
  SchedulingApi,
  SchedulingClient,
  SchedulingDispatcherOptions,
  SchedulingMethod,
} from "@handijitcom/domain-scheduling";

type AnyFunction = (...args: never[]) => unknown;

/**
 * The service as a screen calls it, through `@handijitcom/data`'s local client: every call goes
 * through the dispatcher and a structured clone, as an IPC round trip makes it, and a refusal
 * comes back as a `SchedulingError` with its code, fields and details. For tests, stories and a
 * single-process host; `readOnly` refuses the writes as an expired program does.
 */
const asSchedulingClient = (
  api: SchedulingApi,
  { readOnly }: SchedulingDispatcherOptions = {}
): SchedulingClient =>
  nestSchedulingClient(
    createLocalClient<Record<SchedulingMethod, AnyFunction>, SchedulingMethod>({
      methods: SCHEDULING_API_METHODS,
      service: flattenSchedulingApi(api),
      writes: SCHEDULING_WRITE_METHODS,
      errors: SCHEDULING_ERROR_REVIVERS,
      ...(readOnly === undefined ? {} : { readOnly }),
    }) as unknown as Record<string, unknown>
  );

export default asSchedulingClient;
