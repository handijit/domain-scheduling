import { createServiceClient } from "@handijitcom/data";
import type { ServiceInvoke } from "@handijitcom/data";

import {
  SCHEDULING_API_METHODS,
  SCHEDULING_ERROR_REVIVERS,
} from "../constants/bridge.constants";
import type {
  AnyFunction,
  SchedulingClient,
  SchedulingMethod,
} from "../types/api";
import nestSchedulingClient from "./nest-scheduling-client";

/**
 * The renderer's half of the bridge: `SchedulingClient` over the program's `invoke` (one IPC
 * channel that carries the method's dotted name and arguments). A refusal comes back as a
 * `SchedulingError` with its code, fields and details (the conflicts); a stale version as data's
 * `DataError` (`VERSION_CONFLICT`).
 */
const createSchedulingClient = (invoke: ServiceInvoke): SchedulingClient =>
  nestSchedulingClient(
    createServiceClient<
      Record<SchedulingMethod, AnyFunction>,
      SchedulingMethod
    >({
      methods: SCHEDULING_API_METHODS,
      invoke,
      errors: SCHEDULING_ERROR_REVIVERS,
    }) as unknown as Record<string, unknown>
  );

export default createSchedulingClient;
