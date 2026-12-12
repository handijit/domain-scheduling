import { zonedTimeToInstant } from "@handijitcom/date";

/** The instant (milliseconds) a wall time happens at in a time zone. */
const instantOfWall = (wall: string, timeZone: string): number =>
  zonedTimeToInstant(wall.slice(0, 10), wall.slice(11), { timeZone });

export default instantOfWall;
