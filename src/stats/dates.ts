/**
 * Calendar arithmetic on local dates, YYYY-MM-DD (spec 5, D-127). A date is a
 * label for a day, not an instant: nothing here reads the clock or the
 * machine's time zone, and no step adds 24 hours, so DST days (23 or 25 hours
 * long) and February 29 are one day each.
 *
 * Dates become day numbers (days since 1970-01-01) through Date.UTC, which
 * has no time zone, and back through integer arithmetic. ES2023 has no
 * Temporal, and the spec allows no new dependencies.
 *
 * Every date passed in is assumed real (stored dates pass isLocalDate first,
 * spec 9). Dates in this form also sort as text, so `a < b` compares days.
 */

/** 0 = Sunday … 6 = Saturday, as Date.getUTCDay counts. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

const pad = (value: number, length: number): string => String(value).padStart(length, '0')

function parts(date: string): { readonly year: number; readonly month: number; readonly day: number } {
  const [year, month, day] = date.split('-').map(Number)
  return { year, month, day }
}

/** The date for a year, month (1–12) and day. */
export function dateOf(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`
}

/** The year of a date. */
export function yearOf(date: string): number {
  return parts(date).year
}

/** The month of a date, 1–12. */
export function monthOf(date: string): number {
  return parts(date).month
}

/** The day of the month of a date, 1–31. */
export function dayOfMonth(date: string): number {
  return parts(date).day
}

/** Days since 1970-01-01 (negative before it). */
export function dayNumber(date: string): number {
  const { year, month, day } = parts(date)
  return Date.UTC(year, month - 1, day) / 86_400_000
}

/**
 * The date of a day number: the inverse of dayNumber, by Howard Hinnant's
 * civil-from-days algorithm (proleptic Gregorian calendar, in 400-year eras).
 */
export function dateFromDayNumber(days: number): string {
  const z = days + 719_468
  const era = Math.floor(z / 146_097)
  const dayOfEra = z - era * 146_097
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365)
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153) // 0 = March … 11 = February
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1
  const month = shiftedMonth < 10 ? shiftedMonth + 3 : shiftedMonth - 9
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0)
  return dateOf(year, month, day)
}

/** The date `count` calendar days after `date` (before it, if negative). */
export function addDays(date: string, count: number): string {
  return dateFromDayNumber(dayNumber(date) + count)
}

/** Calendar days from `from` to `to`: 1 from a day to the next, negative if `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from)
}

/** The day of the week. 1970-01-01 was a Thursday. */
export function weekdayOf(date: string): Weekday {
  return (((dayNumber(date) + 4) % 7) + 7) % 7 as Weekday
}

/** The Sunday that starts the week holding `date` (weeks run Sunday to Saturday, D-31). */
export function weekStart(date: string): string {
  return addDays(date, -weekdayOf(date))
}

/** The Saturday that ends the week holding `date`. */
export function weekEnd(date: string): string {
  return addDays(weekStart(date), 6)
}

/** Gregorian leap years: every 4th year, except centuries not divisible by 400. */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const

/** Days in a month (1–12) of a year: February has 29 in a leap year. */
export function daysInMonth(year: number, month: number): number {
  return month === 2 && isLeapYear(year) ? 29 : MONTH_DAYS[month - 1]
}

/** The first day of the month holding `date`. */
export function monthStart(date: string): string {
  const { year, month } = parts(date)
  return dateOf(year, month, 1)
}

/** The last day of the month holding `date`. */
export function monthEnd(date: string): string {
  const { year, month } = parts(date)
  return dateOf(year, month, daysInMonth(year, month))
}

/** January 1 of a year. */
export function yearStart(year: number): string {
  return dateOf(year, 1, 1)
}

/** December 31 of a year. */
export function yearEnd(year: number): string {
  return dateOf(year, 12, 31)
}

/** Is `date` within `first`…`last`, both included? */
export function isWithin(date: string, first: string, last: string): boolean {
  return first <= date && date <= last
}
