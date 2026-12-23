// Converts a typed phone number to E.164 (+919876543210), or null if it cannot be one.
// Numbers without a country code are treated as Indian mobiles.
export function toE164(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  const local = digits.replace(/^(0|91(?=\d{10}$))/, "");
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : null;
}
