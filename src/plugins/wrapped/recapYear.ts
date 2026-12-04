/** The year a recap is about: the one ending in December, the one just ended in January, else last year. */
export const recapYear = (now: Date) => (now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1)

/** The chip shows in December and January, like a year-end recap. */
export const inChipWindow = (now: Date) => now.getMonth() === 11 || now.getMonth() === 0

const dayDate = (day: string) => new Date(`${day}T12:00:00`)

/** "8 juillet", "July 8"; French writes the first of the month "1er". */
export function fmtDay(day: string, locale: string) {
  const text = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(dayDate(day))
  return locale.startsWith('fr') ? text.replace(/^1 /, '1er ') : text
}

export const fmtMonthName = (month: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(2026, month, 1))

/** January 4, 2026 was a Sunday. */
export const fmtWeekday = (weekday: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(2026, 0, 4 + weekday))

export const fmtNumber = (value: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)

export const fmtDegrees = (value: number, locale: string) => `${fmtNumber(value, locale)} °C`
