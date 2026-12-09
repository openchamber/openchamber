import { createHash } from 'node:crypto';

export type Cooldown = { until: number; retryAt: number | undefined };

const MAX_CREDENTIALS = 256;
const cooldowns = new Map<string, Cooldown>();

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = `(?<month>${MONTHS.join('|')})`;
const DAY_NAME = '(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)';
const LONG_DAY_NAME = '(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)';
const TIME = '(?<hour>\\d{2}):(?<minute>\\d{2}):(?<second>\\d{2})';
const HTTP_DATES = [
  new RegExp(`^${DAY_NAME}, (?<day>\\d{2}) ${MONTH} (?<year>\\d{4}) ${TIME} GMT$`),
  new RegExp(`^${LONG_DAY_NAME}, (?<day>\\d{2})-${MONTH}-(?<shortYear>\\d{2}) ${TIME} GMT$`),
  new RegExp(`^${DAY_NAME} ${MONTH} (?<day>\\d{2}| \\d) ${TIME} (?<year>\\d{4})$`),
];

// external: https://www.rfc-editor.org/rfc/rfc9110#section-5.6.7 reads a two-digit year more than 50 years ahead as the previous century.
const rfc850Year = (twoDigits: number, now: number) => {
  const currentYear = new Date(now).getUTCFullYear();
  const year = currentYear - (currentYear % 100) + twoDigits;
  return year > currentYear + 50 ? year - 100 : year;
};

const httpDate = (value: string, now: number) => {
  const fields = HTTP_DATES.map((pattern) => pattern.exec(value)?.groups).find((groups) => groups !== undefined);
  if (!fields) return undefined;
  const year = fields.year ? Number(fields.year) : rfc850Year(Number(fields.shortYear), now);
  const month = MONTHS.indexOf(fields.month ?? '');
  const [day, hour, minute, second] = [Number(fields.day), Number(fields.hour), Number(fields.minute), Number(fields.second)];
  if (hour > 23 || minute > 59 || second > 60) return undefined;
  const at = Date.UTC(year, month, day, hour, minute, second);
  const date = new Date(at);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? at : undefined;
};

const retryAfterAt = (response: Response, now: number) => {
  const value = response.headers.get('retry-after');
  if (!value) return undefined;
  if (/^\d+$/.test(value)) {
    const at = new Date(now + Number(value) * 1000).getTime();
    return Number.isFinite(at) ? at : undefined;
  }
  const at = httpDate(value, now);
  return at !== undefined && at > now ? at : undefined;
};

const keyOf = (providerId: string, accessToken: string) =>
  `${providerId}:${createHash('sha256').update(accessToken).digest('hex')}`;

export const activeCooldown = (providerId: string, accessToken: string, now = Date.now()) => {
  const key = keyOf(providerId, accessToken);
  const cooldown = cooldowns.get(key);
  if (cooldown && now < cooldown.until) return cooldown;
  cooldowns.delete(key);
  return null;
};

export const startCooldown = (
  providerId: string,
  accessToken: string,
  response: Response,
  { fallbackMs, maxMs = Number.POSITIVE_INFINITY }: { fallbackMs: number; maxMs?: number },
  now = Date.now(),
): Cooldown => {
  const reported = retryAfterAt(response, now);
  const until = Math.min(reported ?? now + fallbackMs, now + maxMs);
  const cooldown = { until, retryAt: reported !== undefined && until > now ? until : undefined };
  const key = keyOf(providerId, accessToken);
  cooldowns.delete(key);
  if (until > now) {
    cooldowns.set(key, cooldown);
    if (cooldowns.size > MAX_CREDENTIALS) {
      const oldest = cooldowns.keys().next();
      if (!oldest.done) cooldowns.delete(oldest.value);
    }
  }
  return cooldown;
};

export const clearCooldowns = (providerId: string) => {
  for (const key of cooldowns.keys()) {
    if (key.startsWith(`${providerId}:`)) cooldowns.delete(key);
  }
};
