import { SCHEDULING_API_METHODS } from "../constants/bridge.constants";
import type { SchedulingClient } from "../types/api";

/** A flat client of dotted names, grouped as the service is. */
const nestSchedulingClient = (
  flat: Readonly<Record<string, unknown>>
): SchedulingClient => {
  const client: Record<string, unknown> = {};
  for (const method of SCHEDULING_API_METHODS) {
    const [group, name] = method.split(".") as [string, string | undefined];
    if (name === undefined) client[group] = flat[method];
    else {
      client[group] ??= {};
      (client[group] as Record<string, unknown>)[name] = flat[method];
    }
  }
  return client as SchedulingClient;
};

export default nestSchedulingClient;
