/**
 * Returns the current UTC billing/quota period in YYYY-MM format (e.g. "2026-12").
 */
export function getCurrentQuotaPeriod(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * Returns the effective quota usage for read views without mutating the database.
 */
export function getEffectiveUsed(
  used: number,
  quotaPeriod: string,
  currentPeriod: string = getCurrentQuotaPeriod()
): number {
  return quotaPeriod === currentPeriod ? used : 0;
}
