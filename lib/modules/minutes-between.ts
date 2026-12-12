import { daysBetween } from "@handijitcom/date";

import { MINUTES_PER_DAY, minutesOf } from "../helpers/wall-time.helper";

/** The minutes from one wall time to another (negative when `to` is earlier). */
const minutesBetween = (from: string, to: string): number =>
  daysBetween(from.slice(0, 10), to.slice(0, 10)) * MINUTES_PER_DAY +
  minutesOf(to.slice(11)) -
  minutesOf(from.slice(11));

export default minutesBetween;
