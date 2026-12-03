/** Avoids 'Route Route B': prefixes only when the stored name does not already contain the word Route. */
export function routeDisplayName(name: string | undefined): string {
  if (!name) return 'Unknown route';
  return /\broute\b/i.test(name) ? name : `Route ${name}`;
}
