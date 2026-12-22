/**
 * Normalizes a customer mobile number before validation and persistence.
 * Strips formatting characters (+, spaces, dashes, dots, parentheses) and
 * trims leading Indian country code ("91" on 12-digit) or trunk prefix ("0" on 11-digit).
 */
export function normalizeMobile(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
}

export function isValidNormalizedMobile(mobile: string): boolean {
  return /^\d{10}$/.test(mobile);
}
