/**
 * Shared scan pipeline (BFO Smart Scanning).
 * Every input source — USB HID gun, Bluetooth HID, camera, manual typing —
 * normalises through here before product lookup, so pricing/inventory
 * behaviour never depends on how the code was captured.
 *
 * Rules (spec §8.3): keep decoded values as strings, never parse as JS
 * numbers, preserve leading zeros, never silently modify an identifier.
 */

export type ScanSource = 'usb-hid' | 'bluetooth-hid' | 'camera' | 'manual';

export interface ScanPayload {
  rawValue: string;
  source: ScanSource;
  symbology?: string; // often unknown for keyboard-wedge scanners — never guessed
  scannedAt: string;
}

/** Max accepted payload length — oversized QR payloads are rejected (§10.3). */
export const MAX_SCAN_LENGTH = 64;

/**
 * Trim scanner-configured whitespace/CR/LF/NUL suffixes only.
 * Leading zeros and case are preserved — identifiers stay strings.
 */
export function normalizeScanValue(raw: string): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '') // control chars (Enter suffix, NUL padding)
    .trim();
}

export interface FormatCheck {
  format: string;
  valid: boolean;
  reason?: string;
}

function eanCheckDigitOk(digits: string): boolean {
  // digits excludes the check digit (last char)
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const d = digits.charCodeAt(i) - 48;
    // positions counted from the right of the payload (without check digit):
    // odd positions (from right, 1-based) weigh 3 for EAN-13/UPC-A
    const fromRight = digits.length - i;
    sum += fromRight % 2 === 1 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10 === digits.charCodeAt(digits.length) - 48;
}

/**
 * Format-specific validation only when the symbology can be inferred from
 * the decoded text. Keyboard-wedge scanners don't report symbology, so a
 * non-matching value is 'unknown' — not an error — and lookup still runs
 * on the exact string (the backend decides).
 */
export function checkFormat(value: string): FormatCheck {
  if (!value) return { format: 'empty', valid: false, reason: 'Empty scan' };
  if (value.length > MAX_SCAN_LENGTH) {
    return { format: 'oversized', valid: false, reason: `Payload longer than ${MAX_SCAN_LENGTH} characters` };
  }
  const digitsOnly = /^\d+$/.test(value);

  if (digitsOnly) {
    if (value.length === 13) {
      // Check digit is a soft signal only — internal/label codes may not carry a
      // real GS1 checksum, and identifiers are never modified to force a match.
      return eanCheckDigitOk(value)
        ? { format: 'EAN-13', valid: true }
        : { format: 'EAN-13-like', valid: true, reason: 'check digit mismatch (kept as-is)' };
    }
    if (value.length === 12) {
      return { format: 'UPC-A', valid: true };
    }
    if (value.length === 8) {
      return { format: 'EAN-8 / UPC-E', valid: true };
    }
    if (value.length >= 6 && value.length % 2 === 0) {
      return { format: 'ITF-like', valid: true };
    }
    if (value.length >= 4) return { format: 'numeric code', valid: true };
    return { format: 'numeric', valid: false, reason: 'Too short to be a product code' };
  }

  // Alpha-numeric internal labels (Code 128 / Code 39 style)
  if (/^[A-Za-z0-9\-.$/+%:]+$/.test(value)) {
    return { format: 'Code 128 / Code 39-like', valid: true };
  }

  // QR payloads: URLs, GS1 Digital Link, structured text — opaque to us.
  if (value.length <= MAX_SCAN_LENGTH) {
    if (/^https?:\/\//i.test(value)) {
      // Never auto-navigate (§10.3) — treated as an untrusted payload.
      return { format: 'QR / URL payload', valid: true };
    }
    return { format: 'QR / text payload', valid: true };
  }
  return { format: 'unknown', valid: false, reason: 'Unsupported payload' };
}

export function createScan(raw: string, source: ScanSource, symbology?: string): ScanPayload {
  return {
    rawValue: normalizeScanValue(raw),
    source,
    ...(symbology ? { symbology } : {}),
    scannedAt: new Date().toISOString(),
  };
}
