import { addDays } from "@handijitcom/date";

import daysOf from "../modules/days-of";
import type { Stretch, TimeRange } from "../types/model";
import {
  endMinutesOf,
  endTimeOf,
  MINUTES_PER_DAY,
  minutesOf,
  timeOf,
} from "./wall-time.helper";

/** A stretch of a day in minutes after midnight, `[start, end)`, the end up to 1440. */
type Span = readonly [number, number];

/** The whole of a day. */
const WHOLE_DAY: Span = [0, MINUTES_PER_DAY];

/** An eve is a holiday from 13:00 (Law 2429). */
const EVE_FROM = 13 * 60;

/** The minutes of a range of times of day (`00:00` as an end is midnight). */
const spanOf = (range: TimeRange): Span => [
  minutesOf(range.start),
  endMinutesOf(range.end),
];

/** A span as a range of times of day. */
const rangeOf = ([start, end]: Span): TimeRange => ({
  start: timeOf(start),
  end: endTimeOf(end),
});

/** Spans sorted and joined where they touch or meet; empty ones dropped. */
const union = (spans: readonly Span[]): Span[] => {
  const sorted = spans
    .filter(([start, end]) => end > start)
    .toSorted((a, b) => a[0] - b[0]);
  const joined: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = joined.at(-1);
    if (last !== undefined && start <= last[1])
      last[1] = Math.max(last[1], end);
    else joined.push([start, end]);
  }
  return joined;
};

/** What two sets of spans have in common. */
const intersect = (a: readonly Span[], b: readonly Span[]): Span[] =>
  union(
    a.flatMap(([aStart, aEnd]) =>
      b.map(([bStart, bEnd]): Span => [
        Math.max(aStart, bStart),
        Math.min(aEnd, bEnd),
      ])
    )
  );

/** The spans of `a` that `b` leaves. */
const subtract = (a: readonly Span[], b: readonly Span[]): Span[] => {
  const cuts = union(b);
  const rest: Span[] = [];
  // Both sides are in order, so the cuts that end before a span are behind every later one too.
  let first = 0;
  for (const [start, end] of union(a)) {
    while (first < cuts.length && (cuts[first] as Span)[1] <= start) first += 1;
    let at = start;
    for (let index = first; index < cuts.length; index += 1) {
      const [cutStart, cutEnd] = cuts[index] as Span;
      if (cutStart >= end) break;
      if (cutStart > at) rest.push([at, cutStart]);
      at = Math.max(at, cutEnd);
    }
    if (at < end) rest.push([at, end]);
  }
  return rest;
};

/** The part of a stretch on each day it touches, as spans of that day. */
const partsOf = ({
  startsAt,
  endsAt,
}: Stretch): { date: string; span: Span }[] =>
  daysOf(startsAt, endsAt).map((date) => {
    const dayStart = `${date}T00:00`;
    const start = startsAt > dayStart ? minutesOf(startsAt.slice(11)) : 0;
    const end =
      endsAt < `${addDays(date, 1)}T00:00`
        ? minutesOf(endsAt.slice(11))
        : MINUTES_PER_DAY;
    return { date, span: [start, end] as Span };
  });

export {
  EVE_FROM,
  intersect,
  partsOf,
  rangeOf,
  spanOf,
  subtract,
  union,
  WHOLE_DAY,
};
export type { Span };
