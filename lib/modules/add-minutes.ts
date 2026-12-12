import { addDays } from "@handijitcom/date";

import {
  MINUTES_PER_DAY,
  minutesOf,
  timeOf,
} from "../helpers/wall-time.helper";

/** A wall time `minutes` later (or earlier, when negative). */
const addMinutes = (wall: string, minutes: number): string => {
  const total = minutesOf(wall.slice(11)) + minutes;
  const days = Math.floor(total / MINUTES_PER_DAY);
  const date =
    days === 0 ? wall.slice(0, 10) : addDays(wall.slice(0, 10), days);
  return `${date}T${timeOf(total - days * MINUTES_PER_DAY)}`;
};

export default addMinutes;
