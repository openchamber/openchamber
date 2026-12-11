import { decodeNamedCharacterReference } from "decode-named-character-reference";

const LEGACY_NAMES = new Set([
  "AElig", "AMP", "Aacute", "Acirc", "Agrave", "Aring", "Atilde", "Auml", "COPY", "Ccedil", "ETH", "Eacute", "Ecirc", "Egrave", "Euml", "GT",
  "Iacute", "Icirc", "Igrave", "Iuml", "LT", "Ntilde", "Oacute", "Ocirc", "Ograve", "Oslash", "Otilde", "Ouml", "QUOT", "REG", "THORN", "Uacute",
  "Ucirc", "Ugrave", "Uuml", "Yacute", "aacute", "acirc", "acute", "aelig", "agrave", "amp", "aring", "atilde", "auml", "brvbar", "ccedil", "cedil",
  "cent", "copy", "curren", "deg", "divide", "eacute", "ecirc", "egrave", "eth", "euml", "frac12", "frac14", "frac34", "gt", "iacute", "icirc",
  "iexcl", "igrave", "iquest", "iuml", "laquo", "lt", "macr", "micro", "middot", "nbsp", "not", "ntilde", "oacute", "ocirc", "ograve", "ordf",
  "ordm", "oslash", "otilde", "ouml", "para", "plusmn", "pound", "quot", "raquo", "reg", "sect", "shy", "sup1", "sup2", "sup3", "szlig", "thorn",
  "times", "uacute", "ucirc", "ugrave", "uml", "uuml", "yacute", "yen", "yuml",
]);
const LONGEST_LEGACY_NAME = 6;

const WINDOWS_1252 = new Map([
  [0x80, 0x20ac], [0x82, 0x201a], [0x83, 0x0192], [0x84, 0x201e], [0x85, 0x2026], [0x86, 0x2020], [0x87, 0x2021], [0x88, 0x02c6], [0x89, 0x2030],
  [0x8a, 0x0160], [0x8b, 0x2039], [0x8c, 0x0152], [0x8e, 0x017d], [0x91, 0x2018], [0x92, 0x2019], [0x93, 0x201c], [0x94, 0x201d], [0x95, 0x2022],
  [0x96, 0x2013], [0x97, 0x2014], [0x98, 0x02dc], [0x99, 0x2122], [0x9a, 0x0161], [0x9b, 0x203a], [0x9c, 0x0153], [0x9e, 0x017e], [0x9f, 0x0178],
]);

const ALPHANUMERIC_RUN = /[a-zA-Z0-9]+/y;
const DECIMAL_DIGITS = /[0-9]+/y;
const HEX_DIGITS = /[0-9a-fA-F]+/y;
const ALPHANUMERIC = /[a-zA-Z0-9]/;

type Reference = { readonly text: string; readonly end: number };

function runAt(pattern: RegExp, text: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? "";
}

function numericText(value: number): string {
  if (value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return "\uFFFD";
  return String.fromCodePoint(WINDOWS_1252.get(value) ?? value);
}

function numericReference(text: string, start: number): Reference | null {
  const hex = text.charAt(start) === "x" || text.charAt(start) === "X";
  const digitsStart = hex ? start + 1 : start;
  const digits = runAt(hex ? HEX_DIGITS : DECIMAL_DIGITS, text, digitsStart);
  if (digits === "") return null;
  const significant = digits.replace(/^0+/, "");
  const value = significant.length > 8 ? Number.POSITIVE_INFINITY : Number.parseInt(significant === "" ? "0" : significant, hex ? 16 : 10);
  const end = digitsStart + digits.length;
  return { text: numericText(value), end: text.charAt(end) === ";" ? end + 1 : end };
}

function namedReference(text: string, start: number, inAttribute: boolean): Reference | null {
  const run = runAt(ALPHANUMERIC_RUN, text, start);
  if (run === "") return null;
  if (text.charAt(start + run.length) === ";") {
    const decoded = decodeNamedCharacterReference(run);
    if (decoded !== false) return { text: decoded, end: start + run.length + 1 };
  }
  for (let length = Math.min(run.length, LONGEST_LEGACY_NAME); length >= 2; length -= 1) {
    const name = run.slice(0, length);
    if (!LEGACY_NAMES.has(name)) continue;
    const next = text.charAt(start + length);
    if (inAttribute && (next === "=" || ALPHANUMERIC.test(next))) return null;
    const decoded = decodeNamedCharacterReference(name);
    return decoded === false ? null : { text: decoded, end: start + length };
  }
  return null;
}

function decode(text: string, inAttribute: boolean): string {
  if (!text.includes("&")) return text;
  let decoded = "";
  let at = 0;
  for (;;) {
    const ampersand = text.indexOf("&", at);
    if (ampersand === -1) return decoded + text.slice(at);
    decoded += text.slice(at, ampersand);
    const reference = text.charAt(ampersand + 1) === "#" ? numericReference(text, ampersand + 2) : namedReference(text, ampersand + 1, inAttribute);
    if (reference) {
      decoded += reference.text;
      at = reference.end;
    } else {
      decoded += "&";
      at = ampersand + 1;
    }
  }
}

export function decodeText(text: string): string {
  return decode(text, false);
}

export function decodeAttributeValue(value: string): string {
  return decode(value, true);
}
