import type { ConflictItem } from "../types/model";
import describeStretch from "./describe-stretch";

/**
 * What a conflicting record is, in the words the user may see: the branch, the day and hours,
 * the group (or, in scope, the record's title). Out of scope nothing else is named.
 */
const describeItem = (item: ConflictItem): string =>
  [
    item.branchName,
    describeStretch(item.startsAt, item.endsAt),
    item.groupName ?? (item.visible ? item.title : null),
  ]
    .filter((part): part is string => part !== null && part !== "")
    .join(", ");

export default describeItem;
