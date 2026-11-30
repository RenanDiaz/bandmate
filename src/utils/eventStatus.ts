/**
 * Closing shows and rehearsals (docs/specs/event-completion.md §2).
 *
 * Dates are floating `YYYY-MM-DD` strings compared as strings, never through
 * `new Date()`; `today` is `getLocalToday()`.
 */

export type EventStatus = "upcoming" | "scheduled" | "completed" | "cancelled";

/** `upcoming` (shows) / `scheduled` (rehearsals): not completed nor cancelled. */
export function isOpenStatus(status: EventStatus | string | null | undefined): boolean {
  return status === "upcoming" || status === "scheduled";
}

/** Mark completed is offered from the event's day on (decision 1). */
export function isClosable(status: EventStatus | string | null | undefined, date: string, today: string): boolean {
  return isOpenStatus(status) && date <= today;
}

/** An open event whose day has passed: badge "To confirm" (decision 3). */
export function isToConfirm(status: EventStatus | string | null | undefined, date: string, today: string): boolean {
  return isOpenStatus(status) && date < today;
}

/**
 * Cancelling an event dated before today goes through `cancel_past_event`,
 * which sends no push ("it didn't happen", decision 5). Today's or a future
 * event is a real cancellation and notifies.
 */
export function cancelsSilently(date: string, today: string): boolean {
  return date < today;
}

/** The dashboard asks about open events of the last this-many days (§7.1). */
export const TO_CONFIRM_WINDOW_DAYS = 30;

/**
 * First date of the "To confirm" window: `today` minus `days`, as
 * `YYYY-MM-DD`. Computed at local noon so a DST change never moves the day.
 */
export function toConfirmWindowStart(today: string, days: number = TO_CONFIRM_WINDOW_DAYS): string {
  const [y, m, d] = today.split("-").map(Number);
  const date = new Date(y, m - 1, d, 12);
  date.setDate(date.getDate() - days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
