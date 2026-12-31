import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const file = 'lib/projects/scheduled-task-schedule.js';
async function exercise(source) {
  const { normalizeSchedule } = await import(pathToFileURL(source).href);
  const existing = { kind: 'daily', times: ['12:00', '08:00'], timezone: 'Europe/Kyiv' };
  const weekly = normalizeSchedule({ kind: 'weekly', weekdays: [5, 1, 5], times: [] }, existing);
  assert.deepEqual(weekly.times, ['08:00', '12:00']);
  assert.deepEqual(weekly.weekdays, [1, 5]);
  const daily = normalizeSchedule({ kind: 'daily', time: '10:00', times: [' 13:15 ', '10:00'] }, existing);
  const leap = normalizeSchedule({ kind: 'once', date: '2028-02-29', time: '14:00' }, existing);
  const cron = normalizeSchedule({ kind: 'cron', cron: '0 12 * * 1-5' }, existing);
  const errors = [{ ...leap, date: '2027-02-29' }, { ...weekly, weekdays: [-1] }, { ...daily, times: ['24:00'] },
    { ...cron, cron: 'bad' }, { ...daily, timezone: 'Unknown/City' }].map(input => {
    try { normalizeSchedule(input, existing); } catch (error) { return error.message; }
    assert.fail('Expected invalid schedule');
  });
  return { weekly, daily, leap, cron, errors };
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(resolve(reference, file)));
console.log('Weekly fallback, deduplicated times, leap dates, cron and zone errors match');
