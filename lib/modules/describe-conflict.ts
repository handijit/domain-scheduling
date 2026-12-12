import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import type { SchedulingTexts } from "../constants/texts.constants";
import type { Conflict } from "../types/model";
import describeItem from "./describe-item";
import describeStretch from "./describe-stretch";
import fillText from "./fill-text";

/** The sentence of one conflict. */
const describeConflict = (
  conflict: Conflict,
  texts: SchedulingTexts["conflicts"] = SCHEDULING_TEXTS.conflicts
): string =>
  fillText(texts[conflict.kind], {
    resource: conflict.resourceName,
    what:
      conflict.item === null
        ? describeStretch(conflict.startsAt, conflict.endsAt)
        : describeItem(conflict.item),
    when: describeStretch(conflict.startsAt, conflict.endsAt),
    capacity: conflict.capacity ?? 1,
    used: conflict.used ?? 1,
    reason: conflict.reason ?? "",
  });

export default describeConflict;
