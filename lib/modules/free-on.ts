import { partsOf, spanOf, subtract } from "../helpers/span.helper";
import { wallAt } from "../helpers/wall-time.helper";
import type { Stretch, TimeRange } from "../types/model";

/** The free stretches of a day's open hours that holdings leave, as wall times. */
const freeOn = (
  date: string,
  hours: readonly TimeRange[],
  busy: readonly Stretch[]
): Stretch[] => {
  const taken = busy.flatMap((stretch) =>
    partsOf(stretch)
      .filter((part) => part.date === date)
      .map((part) => part.span)
  );
  return subtract(hours.map(spanOf), taken).map(([start, end]) => ({
    startsAt: wallAt(date, start),
    endsAt: wallAt(date, end),
  }));
};

export default freeOn;
