import { SCHEDULING_TEXTS } from "../constants/texts.constants";
import type {
  SchedulingTextOverrides,
  SchedulingTexts,
} from "../constants/texts.constants";

/** The texts with a program's replacements over them. */
const mergeSchedulingTexts = (
  overrides: SchedulingTextOverrides = {}
): SchedulingTexts => ({
  errors: { ...SCHEDULING_TEXTS.errors, ...overrides.errors },
  records: { ...SCHEDULING_TEXTS.records, ...overrides.records },
  fields: { ...SCHEDULING_TEXTS.fields, ...overrides.fields },
  conflicts: { ...SCHEDULING_TEXTS.conflicts, ...overrides.conflicts },
});

export default mergeSchedulingTexts;
