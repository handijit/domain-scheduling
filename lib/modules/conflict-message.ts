import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import type { SchedulingTexts } from "../constants/texts.constants";
import type { Conflict } from "../types/model";
import describeConflict from "./describe-conflict";
import fillText from "./fill-text";

/** The sentence of a refusal: the first conflict, and how many more there are. */
const conflictMessage = (
  conflicts: readonly Conflict[],
  texts: SchedulingTexts["conflicts"] = SCHEDULING_TEXTS.conflicts
): string => {
  const [first] = conflicts as [Conflict, ...Conflict[]];
  const sentence = describeConflict(first, texts);
  return conflicts.length > 1
    ? `${sentence} ${fillText(texts.more, { count: conflicts.length - 1 })}`
    : sentence;
};

export default conflictMessage;
