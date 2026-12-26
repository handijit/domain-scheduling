// The pure entry: the module's rules (a day's hours on a working calendar and a resource's
// availability, open and free time, the most units in use at once, when a resource comes free,
// when steps over several resources fit,
// the cancellation window, an offer's timeout), wall-clock time, the sentence of a conflict,
// input validation, the error class and the Turkish texts, the data process's bridge, and every
// type the other entries share. It loads anywhere (main, the data process, a preload, a page).
// The list below IS the entry's public contract; this file holds no logic.
import {
  SCHEDULING_API_METHODS,
  SCHEDULING_ERROR_REVIVERS,
  SCHEDULING_WRITE_METHODS,
} from "./constants/bridge.constants";
import {
  APPOINTMENT_STATUSES,
  ATTENDANCE_SOURCES,
  ATTENDANCE_STATUSES,
  CONFLICT_KINDS,
  DEFAULT_OFFERS,
  DEFAULT_SLOTS,
  DEFAULT_STATUS_RULES,
  HALF_DAY_RULES,
  HOLIDAY_BEHAVIORS,
  MARK_STATUSES,
  MAX_DURATION_MIN,
  MAX_GROUP_ENTRIES,
  MAX_PREP_MIN,
  MAX_RANGE_DAYS,
  MAX_SERIES_OCCURRENCES,
  MAX_SLOT_DAYS,
  MAX_SLOTS,
  MAX_STRETCH_DAYS,
  OVERRIDE_EVENT,
  RESOURCE_KINDS,
  RESOURCE_STATUSES,
  SCHEDULING_EVENTS,
  SCHEDULING_RECORD_TYPES,
  SEAT_STATUSES,
  SESSION_KINDS,
  SESSION_STATUSES,
} from "./constants/scheduling.constants";
import { SCHEDULING_TEXTS } from "./constants/texts.constants";
import type {
  SchedulingTextOverrides,
  SchedulingTexts,
} from "./constants/texts.constants";
import SchedulingError from "./core/SchedulingError";
import addMinutes from "./modules/add-minutes";
import availabilityOn from "./modules/availability-on";
import type { AvailabilityRule } from "./modules/availability-on";
import calendarDay from "./modules/calendar-day";
import calendarHoursOnSql from "./modules/calendar-hours-on-sql";
import type { CalendarDayInput } from "./modules/calendar-day";
import cancelledOnTime from "./modules/cancelled-on-time";
import commonHours from "./modules/common-hours";
import conflictMessage from "./modules/conflict-message";
import createSchedulingClient from "./modules/create-scheduling-client";
import createSchedulingDispatcher from "./modules/create-scheduling-dispatcher";
import type { SchedulingDispatcherOptions } from "./modules/create-scheduling-dispatcher";
import daysOf from "./modules/days-of";
import describeConflict from "./modules/describe-conflict";
import describeItem from "./modules/describe-item";
import describeStretch from "./modules/describe-stretch";
import earliestFit from "./modules/earliest-fit";
import endOf from "./modules/end-of";
import fieldErrorsOf from "./modules/field-errors-of";
import fillText from "./modules/fill-text";
import flattenSchedulingApi from "./modules/flatten-scheduling-api";
import freeOn from "./modules/free-on";
import hasErrors from "./modules/has-errors";
import instantOfWall from "./modules/instant-of-wall";
import isSchedulingError from "./modules/is-scheduling-error";
import isWallTime from "./modules/is-wall-time";
import mergeSchedulingTexts from "./modules/merge-scheduling-texts";
import minutesBetween from "./modules/minutes-between";
import minutesIn from "./modules/minutes-in";
import nestSchedulingClient from "./modules/nest-scheduling-client";
import offerExpiry from "./modules/offer-expiry";
import type { OfferRule } from "./modules/offer-expiry";
import overlaps from "./modules/overlaps";
import peakUsage from "./modules/peak-usage";
import prepWithinGroup from "./modules/prep-within-group";
import saturated from "./modules/saturated";
import schedulingError from "./modules/scheduling-error";
import startOf from "./modules/start-of";
import suggestSlots from "./modules/suggest-slots";
import type {
  SlotResource,
  SlotSearch,
  SlotSearchNeed,
  SlotSearchStep,
} from "./modules/suggest-slots";
import uncovered from "./modules/uncovered";
import validateAppointmentInput from "./modules/validate-appointment-input";
import validateAvailabilityInput from "./modules/validate-availability-input";
import validateAwayInput from "./modules/validate-away-input";
import validateCalendarExceptionInput from "./modules/validate-calendar-exception-input";
import validateCalendarInput from "./modules/validate-calendar-input";
import validateCandidateQuery from "./modules/validate-candidate-query";
import validatePlanGroupInput from "./modules/validate-plan-group-input";
import validatePlanInput from "./modules/validate-plan-input";
import validateRange from "./modules/validate-range";
import validateResourceInput from "./modules/validate-resource-input";
import validateSeriesInput from "./modules/validate-series-input";
import validateSessionInput from "./modules/validate-session-input";
import validateSlotQuery from "./modules/validate-slot-query";
import validateStatusRuleInput from "./modules/validate-status-rule-input";
import wallOfInstant from "./modules/wall-of-instant";
import type {
  ResourceResolver,
  SchedulingApi,
  SchedulingClient,
  SchedulingMethod,
} from "./types/api";
import type {
  FieldErrors,
  SchedulingErrorCode,
  SchedulingRefusal,
} from "./types/errors";
import type {
  AppointmentId,
  AttendanceId,
  AvailabilityId,
  CalendarExceptionId,
  CalendarId,
  PlanEntryId,
  ResourceId,
  SeriesId,
  SessionId,
  StatusRuleId,
} from "./types/ids";
import type {
  AppointmentInput,
  AppointmentQuery,
  AvailabilityInput,
  AwayInput,
  AwayResult,
  Board,
  CalendarExceptionInput,
  CalendarInput,
  Candidate,
  CandidateQuery,
  CandidateRecord,
  CloseResult,
  ConstraintFinding,
  ConstraintSubject,
  DayPlacement,
  FirstFree,
  FirstFreeQuery,
  FreeSlot,
  FreeTime,
  HolidayLoad,
  HolidayLoadInput,
  MarkBefore,
  MarkOptions,
  Occupancy,
  OfferSweep,
  PlaceQuery,
  PlanGroupInput,
  PlanInput,
  PlanningConstraint,
  PlanQuery,
  RecordRef,
  ResourceInput,
  ResourceQuery,
  ResourceUseInput,
  SeriesInput,
  SeriesOccurrence,
  SeriesResult,
  SessionFieldsInput,
  SessionInput,
  SessionQuery,
  SlotFilter,
  SlotNeed,
  SlotQuery,
  SlotStep,
  SlotSuggestion,
  StatusRuleInput,
  UnmarkInput,
  WriteOptions,
} from "./types/inputs";
import type {
  Allocation,
  Appointment,
  AppointmentStatus,
  Attendance,
  AttendanceSource,
  AttendanceStatus,
  Availability,
  CalendarDay,
  CalendarException,
  Conflict,
  ConflictItem,
  ConflictKind,
  HalfDayRule,
  Holding,
  HolidayBehavior,
  HolidayInfo,
  MarkStatus,
  PlanEntry,
  RecordMeta,
  Resource,
  ResourceStatus,
  ResourceUse,
  Series,
  Session,
  SessionFields,
  SessionStatus,
  StatusFlags,
  StatusRule,
  Stretch,
  TimeRange,
  WeekHours,
  WorkingCalendar,
} from "./types/model";

export {
  addMinutes,
  APPOINTMENT_STATUSES,
  ATTENDANCE_SOURCES,
  ATTENDANCE_STATUSES,
  availabilityOn,
  calendarDay,
  calendarHoursOnSql,
  cancelledOnTime,
  commonHours,
  CONFLICT_KINDS,
  conflictMessage,
  createSchedulingClient,
  createSchedulingDispatcher,
  daysOf,
  DEFAULT_OFFERS,
  DEFAULT_SLOTS,
  DEFAULT_STATUS_RULES,
  describeConflict,
  describeItem,
  describeStretch,
  earliestFit,
  endOf,
  fieldErrorsOf,
  fillText,
  flattenSchedulingApi,
  freeOn,
  HALF_DAY_RULES,
  hasErrors,
  HOLIDAY_BEHAVIORS,
  instantOfWall,
  isSchedulingError,
  isWallTime,
  MARK_STATUSES,
  MAX_DURATION_MIN,
  MAX_GROUP_ENTRIES,
  MAX_PREP_MIN,
  MAX_RANGE_DAYS,
  MAX_SERIES_OCCURRENCES,
  MAX_SLOT_DAYS,
  MAX_SLOTS,
  MAX_STRETCH_DAYS,
  mergeSchedulingTexts,
  minutesBetween,
  minutesIn,
  nestSchedulingClient,
  offerExpiry,
  overlaps,
  OVERRIDE_EVENT,
  peakUsage,
  prepWithinGroup,
  RESOURCE_KINDS,
  RESOURCE_STATUSES,
  saturated,
  SCHEDULING_API_METHODS,
  SCHEDULING_ERROR_REVIVERS,
  SCHEDULING_EVENTS,
  SCHEDULING_RECORD_TYPES,
  SCHEDULING_TEXTS,
  SCHEDULING_WRITE_METHODS,
  schedulingError,
  SchedulingError,
  SEAT_STATUSES,
  SESSION_KINDS,
  SESSION_STATUSES,
  startOf,
  suggestSlots,
  uncovered,
  validateAppointmentInput,
  validateAvailabilityInput,
  validateAwayInput,
  validateCalendarExceptionInput,
  validateCalendarInput,
  validateCandidateQuery,
  validatePlanGroupInput,
  validatePlanInput,
  validateRange,
  validateResourceInput,
  validateSeriesInput,
  validateSessionInput,
  validateSlotQuery,
  validateStatusRuleInput,
  wallOfInstant,
};
export type {
  Allocation,
  Appointment,
  AppointmentId,
  AppointmentInput,
  AppointmentQuery,
  AppointmentStatus,
  Attendance,
  AttendanceId,
  AttendanceSource,
  AttendanceStatus,
  Availability,
  AvailabilityId,
  AvailabilityInput,
  AvailabilityRule,
  AwayInput,
  AwayResult,
  Board,
  CalendarDay,
  CalendarDayInput,
  CalendarException,
  CalendarExceptionId,
  CalendarExceptionInput,
  CalendarId,
  CalendarInput,
  Candidate,
  CandidateQuery,
  CandidateRecord,
  CloseResult,
  Conflict,
  ConflictItem,
  ConflictKind,
  ConstraintFinding,
  ConstraintSubject,
  DayPlacement,
  FieldErrors,
  FirstFree,
  FirstFreeQuery,
  FreeSlot,
  FreeTime,
  HalfDayRule,
  Holding,
  HolidayBehavior,
  HolidayInfo,
  HolidayLoad,
  HolidayLoadInput,
  MarkBefore,
  MarkOptions,
  MarkStatus,
  Occupancy,
  OfferRule,
  OfferSweep,
  PlaceQuery,
  PlanEntry,
  PlanEntryId,
  PlanGroupInput,
  PlanInput,
  PlanningConstraint,
  PlanQuery,
  RecordMeta,
  RecordRef,
  Resource,
  ResourceId,
  ResourceInput,
  ResourceQuery,
  ResourceResolver,
  ResourceStatus,
  ResourceUse,
  ResourceUseInput,
  SchedulingApi,
  SchedulingClient,
  SchedulingDispatcherOptions,
  SchedulingErrorCode,
  SchedulingMethod,
  SchedulingRefusal,
  SchedulingTextOverrides,
  SchedulingTexts,
  Series,
  SeriesId,
  SeriesInput,
  SeriesOccurrence,
  SeriesResult,
  Session,
  SessionFields,
  SessionFieldsInput,
  SessionId,
  SessionInput,
  SessionQuery,
  SessionStatus,
  SlotFilter,
  SlotNeed,
  SlotQuery,
  SlotResource,
  SlotSearch,
  SlotSearchNeed,
  SlotSearchStep,
  SlotStep,
  SlotSuggestion,
  StatusFlags,
  StatusRule,
  StatusRuleId,
  StatusRuleInput,
  UnmarkInput,
  Stretch,
  TimeRange,
  WeekHours,
  WorkingCalendar,
  WriteOptions,
};
