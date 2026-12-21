import { DEFAULT_SLOTS } from "../constants/scheduling.constants";
import { subtract, union } from "../helpers/span.helper";
import type { Span } from "../helpers/span.helper";
import type { ResourceId } from "../types/ids";
import type { SlotSuggestion } from "../types/inputs";
import type { Holding, ResourceUse, Stretch } from "../types/model";
import addMinutes from "./add-minutes";
import minutesBetween from "./minutes-between";
import saturated from "./saturated";

/** A resource as the search reads it. */
type SlotResource = {
  id: string;
  /** Units that can be used at once; 1 for a unit resource. */
  capacity: number;
  /** When it is open, over the days searched. */
  open: readonly Stretch[];
  /** What holds it, a preparation included. */
  holdings: readonly Holding[];
};
/** A need of a step, its candidates found already. */
type SlotSearchNeed = {
  /** The ids of the resources that can serve it, in the order to try them. */
  candidates: readonly string[];
  /** Units of a countable resource; default 1. */
  quantity?: number;
  /** The minutes the resource stays taken after the step; default 0. */
  prepMin?: number;
  /** A name shared by needs of several steps that one resource must serve. */
  as?: string;
};
/** A step of the search. */
type SlotSearchStep = {
  minutes: number;
  needs: readonly SlotSearchNeed[];
  /** Whether the customer must be there; default true. */
  holdsCustomer?: boolean;
};
/** What `suggestSlots` looks through. */
type SlotSearch = Stretch & {
  resources: readonly SlotResource[];
  steps: readonly SlotSearchStep[];
  /** Minutes between the starting times tried, counted from midnight; default 5. */
  gridMin?: number;
  /** How many starting times to give; default 10. */
  limit?: number;
  /** Resources to choose first. */
  preferred?: readonly string[];
  /** Preparation by resource id; the longer of it and the need's. */
  resourcePrepMin?: Readonly<Record<string, number>>;
  /** Stretches in which the customer is taken already. */
  customerBusy?: readonly Stretch[];
  /** The last word on a step's resources chosen together (the sector constraints). */
  accepts?: (
    step: number,
    stretch: Stretch,
    uses: readonly ResourceUse[]
  ) => boolean;
};

/** A need's place: its step, and where it stands among the step's needs. */
type Place = { step: number; need: number; quantity: number };
/** A resource that may serve a role, its free time for the units asked, in minutes. */
type Option = {
  id: string;
  preferred: boolean;
  places: readonly {
    from: number;
    to: number;
    prep: number;
    /** Open and with room left. */
    free: readonly Span[];
    /** Without room left, open or not. */
    full: readonly Span[];
  }[];
};
/** One resource to choose: a need, or the needs of several steps tied by a name. */
type Role = { places: Place[]; options: Option[] };

/** The span that holds a minute, or the first one after it. */
const spanAt = (spans: readonly Span[], minute: number): Span | undefined => {
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((spans[middle] as Span)[1] > minute) high = middle;
    else low = middle + 1;
  }
  return spans[low];
};

/** Whether nothing of `spans` meets `[start, end)`. */
const isClear = (spans: readonly Span[], start: number, end: number): boolean =>
  start >= end || (spanAt(spans, start)?.[0] ?? end) >= end;

/** The free minutes an option leaves unused around its places from a start; null: it is taken. */
const leftOver = (option: Option, start: number): number | null => {
  let left = 0;
  for (const { from, to, prep, free, full } of option.places) {
    const span = spanAt(free, start + from);
    if (span === undefined || span[0] > start + from || span[1] < start + to)
      return null;
    // A preparation may run past closing time, never into another record.
    if (!isClear(full, start + to, start + to + prep)) return null;
    left += span[1] - span[0] - (to - from);
  }
  return left;
};

/**
 * When steps that follow one another can be booked: the starting times on the grid within the
 * stretch at which every step finds all its resources free and open together, with what serves
 * each need. A resource stays taken for its preparation after a step; needs that share a name
 * take one resource through their steps; a step's needs take different ones. At a time, a
 * preferred resource is chosen first, then the one whose free time is left the least cut up, then
 * the first listed. Times with preferred resources come first, each group from the earliest.
 */
const suggestSlots = ({
  startsAt,
  endsAt,
  resources,
  steps,
  gridMin = DEFAULT_SLOTS.gridMin,
  limit = DEFAULT_SLOTS.limit,
  preferred = [],
  resourcePrepMin = {},
  customerBusy = [],
  accepts,
}: SlotSearch): SlotSuggestion[] => {
  // The search runs on whole minutes after the first day's midnight.
  const origin = `${startsAt.slice(0, 10)}T00:00`;
  const minuteOf = (wall: string): number => minutesBetween(origin, wall);
  const spansOf = (stretches: readonly Stretch[]): Span[] =>
    union(
      stretches.map((each): Span => [
        minuteOf(each.startsAt),
        minuteOf(each.endsAt),
      ])
    );

  const offsets: number[] = [0];
  for (const { minutes } of steps)
    offsets.push((offsets.at(-1) as number) + minutes);
  const offset = (step: number): number => offsets[step] as number;
  const length = offset(steps.length);

  const byId = new Map(resources.map((each) => [each.id, each]));
  const wanted = new Set(preferred);
  const times = new Map<
    string,
    Pick<Option["places"][number], "free" | "full">
  >();
  const timesOf = (resource: SlotResource, quantity: number) => {
    const key = `${quantity}|${resource.id}`;
    let found = times.get(key);
    if (found === undefined) {
      const full = spansOf(
        saturated(resource.holdings, resource.capacity - quantity + 1)
      );
      found = { full, free: subtract(spansOf(resource.open), full) };
      times.set(key, found);
    }
    return found;
  };

  const roles: Role[] = [];
  const named = new Map<string, Role>();
  const needOf = ({ step, need }: Place): SlotSearchNeed =>
    (steps[step] as SlotSearchStep).needs[need] as SlotSearchNeed;
  for (const [step, { needs }] of steps.entries())
    for (const [need, { as, quantity = 1 }] of needs.entries()) {
      const tied = as === undefined ? undefined : named.get(as);
      const role = tied ?? { places: [], options: [] };
      role.places.push({ step, need, quantity });
      if (tied !== undefined) continue;
      roles.push(role);
      if (as !== undefined) named.set(as, role);
    }
  for (const role of roles) {
    const [first, ...rest] = role.places as [Place, ...Place[]];
    role.options = [...new Set(needOf(first).candidates)].flatMap(
      (id): Option[] => {
        const resource = byId.get(id);
        return resource === undefined ||
          rest.some((place) => !needOf(place).candidates.includes(id)) ||
          role.places.some(({ quantity }) => quantity > resource.capacity)
          ? []
          : [
              {
                id,
                preferred: wanted.has(id),
                places: role.places.map((place) => ({
                  from: offset(place.step),
                  to: offset(place.step + 1),
                  prep: Math.max(
                    needOf(place).prepMin ?? 0,
                    resourcePrepMin[id] ?? 0
                  ),
                  ...timesOf(resource, place.quantity),
                })),
              },
            ];
      }
    );
  }

  const busy = spansOf(customerBusy);
  const customerFree = (start: number): boolean =>
    steps.every(
      ({ holdsCustomer = true }, step) =>
        !holdsCustomer ||
        isClear(busy, start + offset(step), start + offset(step + 1))
    );

  const stretchAt = (start: number, step: number): Stretch => ({
    startsAt: addMinutes(origin, start + offset(step)),
    endsAt: addMinutes(origin, start + offset(step + 1)),
  });
  /** What serves a step's needs, in their order. */
  const usesOf = (chosen: readonly Option[], step: number): ResourceUse[] => {
    const uses: ResourceUse[] = [];
    for (const [index, { places }] of roles.entries())
      for (const [at, place] of places.entries()) {
        if (place.step !== step) continue;
        const option = chosen[index] as Option;
        const { prep } = option.places[at] as Option["places"][number];
        uses[place.need] = {
          resourceId: option.id as ResourceId,
          quantity: place.quantity,
          ...(prep > 0 ? { prepMin: prep } : {}),
        };
      }
    return uses;
  };
  // A step is judged once the last of its roles is chosen.
  const completes = roles.map((_, index) =>
    steps.flatMap((_step, step) =>
      roles.findLastIndex(({ places }) =>
        places.some((place) => place.step === step)
      ) === index
        ? [step]
        : []
    )
  );
  // The roles that stand beside a role in a step: they take other resources than it.
  const beside = roles.map(({ places }, index) =>
    roles.flatMap((other, at) =>
      at < index &&
      other.places.some((place) =>
        places.some((each) => each.step === place.step)
      )
        ? [at]
        : []
    )
  );

  const choose = (start: number): Option[] | null => {
    const offered: Option[][] = [];
    for (const { options } of roles) {
      const free = options.flatMap((option) => {
        const left = leftOver(option, start);
        return left === null ? [] : [{ option, left }];
      });
      if (free.length === 0) return null;
      offered.push(
        free
          .toSorted(
            (a, b) =>
              Number(b.option.preferred) - Number(a.option.preferred) ||
              a.left - b.left
          )
          .map(({ option }) => option)
      );
    }
    const chosen: Option[] = [];
    const settle = (index: number): boolean => {
      if (index === roles.length) return true;
      for (const option of offered[index] as Option[]) {
        if (
          (beside[index] as number[]).some(
            (at) => (chosen[at] as Option).id === option.id
          )
        )
          continue;
        chosen[index] = option;
        if (
          (accepts === undefined ||
            (completes[index] as number[]).every((step) =>
              accepts(step, stretchAt(start, step), usesOf(chosen, step))
            )) &&
          settle(index + 1)
        )
          return true;
      }
      return false;
    };
    return settle(0) ? chosen : null;
  };

  const best = roles.filter(({ options }) =>
    options.some((option) => option.preferred)
  ).length;
  const found: { start: number; chosen: Option[]; score: number }[] = [];
  const last = minuteOf(endsAt) - length;
  let complete = 0;
  for (
    let start = Math.ceil(minuteOf(startsAt) / gridMin) * gridMin;
    start <= last && complete < limit;
    start += gridMin
  ) {
    if (!customerFree(start)) continue;
    const chosen = choose(start);
    if (chosen === null) continue;
    const score = chosen.filter((option) => option.preferred).length;
    found.push({ start, chosen, score });
    // Enough times with every preferred resource there can be: no later one comes before them.
    if (score === best) complete += 1;
  }

  // A stable sort: times with as many preferred resources keep their order.
  return found
    .toSorted((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ start, chosen, score }) => ({
      startsAt: addMinutes(origin, start),
      endsAt: addMinutes(origin, start + length),
      preferred: score > 0,
      steps: steps.map((_, step) => ({
        ...stretchAt(start, step),
        resources: usesOf(chosen, step),
      })),
    }));
};

export type { SlotResource, SlotSearch, SlotSearchNeed, SlotSearchStep };
export default suggestSlots;
