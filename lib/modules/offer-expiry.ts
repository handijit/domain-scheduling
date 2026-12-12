/** The waiting list's offer timeouts. */
type OfferRule = {
  /** How long an offer stands, in minutes. */
  minutes: number;
  /** How long it stands when the session is near. */
  shortMinutes: number;
  /** How near (minutes to the start) a session is for the short timeout. */
  shortWithinMinutes: number;
};

/**
 * When an offer made at `now` (milliseconds) runs out: after `minutes`, or `shortMinutes` when
 * the session starts within `shortWithinMinutes`; never after the session's start.
 */
const offerExpiry = (
  now: number,
  sessionStart: number,
  rule: OfferRule
): number => {
  const short = sessionStart - now < rule.shortWithinMinutes * 60_000;
  const expiry = now + (short ? rule.shortMinutes : rule.minutes) * 60_000;
  return Math.min(expiry, Math.max(sessionStart, now));
};

export type { OfferRule };
export default offerExpiry;
