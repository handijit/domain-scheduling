import reviveSchedulingError from "../helpers/revive-scheduling-error.helper";
import type { SchedulingMethod } from "../types/api";

/**
 * Every method of `SchedulingApi` that crosses the data process's bridge (`@handijitcom/data`'s
 * service client and dispatcher), by its dotted name; reads first, then writes. The
 * registrations (`resources.register`, `resources.registerConstraint`, `sessions.registerKinds`)
 * stay in-process: they take functions or set the program up. `SCHEDULING_WRITE_METHODS` names
 * the writes, which a read-only (expired) program refuses.
 */
const SCHEDULING_API_METHODS: readonly SchedulingMethod[] = [
  "resources.get",
  "resources.list",
  "resources.firstFree",
  "resources.candidates",
  "availability.list",
  "availability.openHours",
  "availability.freeTimes",
  "calendar.get",
  "calendar.list",
  "calendar.exceptions",
  "calendar.days",
  "calendar.place",
  "appointments.get",
  "appointments.list",
  "appointments.check",
  "sessions.get",
  "sessions.list",
  "sessions.check",
  "sessions.previewSeries",
  "sessions.getSeries",
  "sessions.listSeries",
  "sessions.kinds",
  "plan.get",
  "plan.list",
  "plan.check",
  "plan.board",
  "slots.suggest",
  "attendance.list",
  "attendance.history",
  "statusRules.list",
  "freeSlots",
  "occupancy",
  "resources.save",
  "resources.remove",
  "availability.save",
  "availability.remove",
  "availability.markAway",
  "calendar.save",
  "calendar.remove",
  "calendar.saveException",
  "calendar.removeException",
  "calendar.loadHolidays",
  "appointments.save",
  "appointments.setStatus",
  "appointments.link",
  "appointments.cancel",
  "appointments.reopen",
  "appointments.remove",
  "sessions.save",
  "sessions.cancel",
  "sessions.reopen",
  "sessions.remove",
  "sessions.saveSeries",
  "plan.save",
  "plan.saveGroup",
  "plan.remove",
  "attendance.mark",
  "attendance.unmark",
  "attendance.close",
  "attendance.reopen",
  "attendance.enroll",
  "attendance.cancel",
  "attendance.acceptOffer",
  "attendance.expireOffers",
  "statusRules.save",
  "rebuild",
];

/** The methods that write. */
const SCHEDULING_WRITE_METHODS: readonly SchedulingMethod[] =
  SCHEDULING_API_METHODS.slice(
    SCHEDULING_API_METHODS.indexOf("resources.save")
  );

/** The error revivers of the module's client: a `SchedulingError` comes back as one. */
const SCHEDULING_ERROR_REVIVERS = Object.freeze({
  SchedulingError: reviveSchedulingError,
});

export {
  SCHEDULING_API_METHODS,
  SCHEDULING_ERROR_REVIVERS,
  SCHEDULING_WRITE_METHODS,
};
