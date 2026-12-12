import { SCHEDULING_API_METHODS } from "../constants/bridge.constants";
import type {
  AnyFunction,
  SchedulingApi,
  SchedulingMethod,
} from "../types/api";

/** The service's methods by their dotted names, for data's dispatcher. */
const flattenSchedulingApi = (
  service: SchedulingApi
): Record<SchedulingMethod, AnyFunction> => {
  const groups = service as unknown as Record<
    string,
    AnyFunction | Record<string, AnyFunction>
  >;
  return Object.fromEntries(
    SCHEDULING_API_METHODS.map((method) => {
      const [group, name] = method.split(".") as [string, string | undefined];
      const owner = groups[group] as Record<string, AnyFunction> | AnyFunction;
      const fn =
        name === undefined
          ? (owner as AnyFunction)
          : ((owner as Record<string, AnyFunction>)[name] as AnyFunction).bind(
              owner
            );
      return [method, fn];
    })
  ) as Record<SchedulingMethod, AnyFunction>;
};

export default flattenSchedulingApi;
