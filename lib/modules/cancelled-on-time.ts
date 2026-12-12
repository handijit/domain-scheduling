import minutesBetween from "./minutes-between";

/** Whether a cancellation is on time: at least the window's minutes before the start. */
const cancelledOnTime = (
  startsAt: string,
  nowWall: string,
  windowMin: number | null
): boolean =>
  windowMin === null || minutesBetween(nowWall, startsAt) >= windowMin;

export default cancelledOnTime;
