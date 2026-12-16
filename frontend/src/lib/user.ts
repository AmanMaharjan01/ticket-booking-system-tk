const STORAGE_KEY = 'booking.userId';

let cached: string | undefined;

/**
 * Mocked identity (auth is out of scope): a random id generated once per browser and
 * kept in localStorage, so "My bookings" survives reloads. Falls back to an in-memory
 * id when storage is unavailable (private mode, tests).
 */
export function getUserId(): string {
  if (cached) return cached;
  try {
    cached = localStorage.getItem(STORAGE_KEY) ?? undefined;
    if (!cached) {
      cached = `guest-${crypto.randomUUID()}`;
      localStorage.setItem(STORAGE_KEY, cached);
    }
  } catch {
    cached ??= `guest-${crypto.randomUUID()}`;
  }
  return cached;
}

/** Short, human-friendly form for display, e.g. "Guest 3F2A". */
export function getUserDisplayName(): string {
  return `Guest ${getUserId().slice(-4).toUpperCase()}`;
}
