export type Decimal = { negative: boolean; digits: string; exponent: number };

export type Rounding =
  | { kind: "fraction"; minFraction: number; maxFraction: number }
  | { kind: "significant"; minSignificant: number; maxSignificant: number }
  | { kind: "morePrecision"; minFraction: number; maxFraction: number; minSignificant: number; maxSignificant: number };

export type Rounded = { negative: boolean; integer: string; fraction: string };

export type RoundedDecimal = { value: Decimal; minFraction: number; minSignificant: number };

type SignificantDigits = { digits: string; exponent: number };

function trim(digits: string, exponent: number): SignificantDigits {
  let start = 0;
  while (start < digits.length && digits[start] === "0") start += 1;
  let end = digits.length;
  while (end > start && digits[end - 1] === "0") {
    end -= 1;
    exponent += 1;
  }
  const kept = digits.slice(start, end);
  return { digits: kept, exponent: kept ? exponent : 0 };
}

export function toDecimal(value: number): Decimal {
  const negative = value < 0 || Object.is(value, -0);
  const text = String(Math.abs(value));
  const [mantissa, power = "0"] = text.split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const { digits, exponent } = trim(whole + fraction, Number(power) - fraction.length);
  return { negative, digits, exponent };
}

export function isZero(decimal: Decimal): boolean {
  return decimal.digits.length === 0;
}

export function magnitude(decimal: Decimal): number {
  return decimal.digits.length + decimal.exponent - 1;
}

export function shift(decimal: Decimal, by: number): Decimal {
  return isZero(decimal) ? decimal : { ...decimal, exponent: decimal.exponent + by };
}

function increment(digits: string): string {
  const chars = digits.split("");
  let index = chars.length - 1;
  while (index >= 0) {
    if (chars[index] === "9") {
      chars[index] = "0";
      index -= 1;
    } else {
      chars[index] = String(Number(chars[index]) + 1);
      return chars.join("");
    }
  }
  return `1${chars.join("")}`;
}

export function roundAt(decimal: Decimal, position: number): Decimal {
  if (isZero(decimal) || decimal.exponent >= position) return decimal;
  const drop = position - decimal.exponent;
  const keep = decimal.digits.length - drop;
  let kept: string;
  let roundUp: boolean;
  if (keep < 0) {
    kept = "";
    roundUp = false;
  } else {
    kept = decimal.digits.slice(0, keep);
    roundUp = decimal.digits[keep] >= "5";
  }
  if (roundUp) kept = kept ? increment(kept) : "1";
  const trimmed = trim(kept, position);
  return { negative: decimal.negative, digits: trimmed.digits, exponent: trimmed.exponent };
}

function fractionPosition(maxFraction: number): number {
  return -maxFraction;
}

function significantPosition(decimal: Decimal, maxSignificant: number): number {
  return magnitude(decimal) - maxSignificant + 1;
}

export function round(decimal: Decimal, rounding: Rounding): RoundedDecimal {
  if (rounding.kind === "fraction") {
    return { value: roundAt(decimal, fractionPosition(rounding.maxFraction)), minFraction: rounding.minFraction, minSignificant: 0 };
  }
  if (rounding.kind === "significant") {
    const value = isZero(decimal) ? decimal : roundAt(decimal, significantPosition(decimal, rounding.maxSignificant));
    return { value, minFraction: 0, minSignificant: rounding.minSignificant };
  }
  const byFraction = fractionPosition(rounding.maxFraction);
  const bySignificant = isZero(decimal) ? byFraction : significantPosition(decimal, rounding.maxSignificant);
  if (bySignificant <= byFraction) {
    return { value: isZero(decimal) ? decimal : roundAt(decimal, bySignificant), minFraction: 0, minSignificant: rounding.minSignificant };
  }
  return { value: roundAt(decimal, byFraction), minFraction: rounding.minFraction, minSignificant: 0 };
}

export function digitsOf(decimal: Decimal, minFraction: number, minSignificant: number, minInteger = 1): Rounded {
  const { digits, exponent } = decimal;
  let integer: string;
  let fraction: string;
  if (!digits) {
    integer = "0";
    fraction = "";
  } else if (exponent >= 0) {
    integer = digits + "0".repeat(exponent);
    fraction = "";
  } else {
    const point = digits.length + exponent;
    integer = point > 0 ? digits.slice(0, point) : "0";
    fraction = point > 0 ? digits.slice(point) : "0".repeat(-point) + digits;
  }
  let wantFraction = minFraction;
  if (minSignificant > 0) {
    const shown = integer === "0" ? fraction.replace(/^0+/, "").length : integer.length + fraction.length;
    const missing = minSignificant - Math.max(shown, digits ? 0 : 1);
    if (missing > 0) wantFraction = Math.max(wantFraction, fraction.length + missing);
  }
  if (fraction.length < wantFraction) fraction += "0".repeat(wantFraction - fraction.length);
  if (integer.length < minInteger) integer = "0".repeat(minInteger - integer.length) + integer;
  return { negative: decimal.negative, integer, fraction };
}
