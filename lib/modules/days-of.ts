import { addDays } from "@handijitcom/date";

/** The days a stretch of wall time touches, first to last (an end at `00:00` ends the day before). */
const daysOf = (startsAt: string, endsAt: string): string[] => {
  const last =
    endsAt.slice(11) === "00:00"
      ? addDays(endsAt.slice(0, 10), -1)
      : endsAt.slice(0, 10);
  const days: string[] = [];
  for (let day = startsAt.slice(0, 10); day <= last; day = addDays(day, 1))
    days.push(day);
  return days;
};

export default daysOf;
