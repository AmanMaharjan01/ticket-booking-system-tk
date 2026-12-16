const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/**
 * Prices travel as integer cents (no floating-point money). Everyone sees USD,
 * per the brief, formatted the same way wherever they are.
 */
export function formatUsd(cents: number) {
  return usd.format(cents / 100);
}

/**
 * Event times are shown in the viewer's own time zone, with the zone name, so a user
 * in Kathmandu and one in London both read an unambiguous local time.
 */
export function formatEventDate(iso: string, locale?: string) {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
}
