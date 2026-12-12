import { instantToZonedTime } from "@handijitcom/date";

/** The wall time (to the minute) an instant shows in a time zone. */
const wallOfInstant = (instant: number, timeZone: string): string => {
  const zoned = instantToZonedTime(instant, { timeZone });
  return `${zoned.date}T${zoned.time.slice(0, 5)}`;
};

export default wallOfInstant;
