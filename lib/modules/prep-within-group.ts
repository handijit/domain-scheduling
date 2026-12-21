import type { ResourceUseInput } from "../types/inputs";
import type { Stretch } from "../types/model";
import minutesBetween from "./minutes-between";

/** An entry of a group, as the rule reads it. */
type GroupEntry = Stretch & { resources: readonly ResourceUseInput[] };

/**
 * The entries of a group with each resource's preparation cut where the group itself takes the
 * resource again: a room is prepared once, after the appointment's last step in it, not between
 * its steps. A gap between two uses (a waiting step elsewhere) keeps the part that fits in it.
 */
const prepWithinGroup = <Entry extends GroupEntry>(
  entries: readonly Entry[]
): Entry[] =>
  entries.map((entry) => ({
    ...entry,
    resources: entry.resources.map((use) => {
      const { prepMin = 0 } = use;
      if (prepMin === 0) return use;
      const gaps = entries
        .filter(
          (other) =>
            other.endsAt > entry.endsAt &&
            other.resources.some((each) => each.resourceId === use.resourceId)
        )
        .map((other) =>
          Math.max(0, minutesBetween(entry.endsAt, other.startsAt))
        );
      return { ...use, prepMin: Math.min(prepMin, ...gaps) };
    }),
  }));

export default prepWithinGroup;
