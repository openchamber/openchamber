import { describe, expect, it } from 'vitest';

import { parseWorkflowScript, plannedPhases } from './script.js';

const script = (body, meta = "{ name: 'audit-routes', description: 'Audit every route', phases: ['Find', 'Audit'] }") => `export const meta = ${meta}\n${body}`;

describe('parseWorkflowScript', () => {
  it('splits meta from the body', () => {
    const parsed = parseWorkflowScript(script("phase('Find')\nconst files = await agent('List files')\nreturn files"));
    expect(parsed.meta).toEqual({ name: 'audit-routes', description: 'Audit every route', phases: ['Find', 'Audit'], args: null, triggers: [], concurrency: 1 });
    expect(parsed.body).toContain("const files = await agent('List files')");
  });

  it('skips leading comments and reads braces inside strings', () => {
    const parsed = parseWorkflowScript(`// header\n/* block */\nexport const meta = { name: 'x', description: 'has } and { inside', phases: [] };\nreturn 1`);
    expect(parsed.meta.description).toBe('has } and { inside');
    expect(parsed.body.trim()).toBe('return 1');
  });

  it('takes the phases from phase() calls when meta lists none', () => {
    const parsed = parseWorkflowScript(script("phase('One')\nphase(\"Two\")\nreturn 1", "{ name: 'x', description: 'd' }"));
    expect(plannedPhases(parsed)).toEqual(['One', 'Two']);
  });

  it('reads triggers and the concurrency limit', () => {
    const parsed = parseWorkflowScript(script('return 1', "{ name: 'x', description: 'd', concurrency: 2, triggers: [{ cron: '0 9 * * 1-5', timezone: 'Europe/Kyiv' }, { event: 'pr', args: { url: 'https://github.com/o/r/pull/1' } }, { event: 'github/pr-merged' }] }"));
    expect(parsed.meta.concurrency).toBe(2);
    expect(parsed.meta.triggers).toEqual([
      { cron: '0 9 * * 1-5', timezone: 'Europe/Kyiv' },
      { event: 'pr', args: { url: 'https://github.com/o/r/pull/1' } },
      { event: 'github/pr-merged', args: {} },
    ]);
  });

  it.each([
    ['a cron with seconds', "{ cron: '*/5 * * * * *' }", /five-field cron/],
    ['a cron that does not parse', "{ cron: '61 * * * *' }", /not a cron expression/],
    ['an unknown time zone', "{ cron: '0 9 * * *', timezone: 'Mars/Olympus' }", /not a cron expression and time zone/],
    ['both cron and event', "{ cron: '0 9 * * *', event: 'pr' }", /each \{ cron, timezone \}, \{ event, args \}/],
    ['two webhooks', "{ webhook: 'github' }, { webhook: 'generic' }", /at most one webhook trigger/],
    ['a delivery header on a known service', "{ webhook: 'github', deliveryHeader: 'X-Id' }", /deliveryHeader is only for "generic"/],
    ['an event that names no source', "{ event: 'merged' }", /"pr" or a source wait.list names/],
    ['nested args', "{ event: 'pr', args: { url: { href: 'x' } } }", /args of strings, numbers and booleans/],
    ['an unknown field', "{ cron: '0 9 * * *', every: 5 }", /meta.triggers\[0\]: Unrecognized key: "every"/],
  ])('refuses a trigger with %s', (_, trigger, message) => {
    expect(() => parseWorkflowScript(script('return 1', `{ name: 'x', description: 'd', triggers: [${trigger}] }`))).toThrow(message);
  });

  it('reads declared args', () => {
    const parsed = parseWorkflowScript(script('return 1', "{ name: 'x', description: 'd', args: { prs: { type: 'array', items: 'number', required: true, description: 'Pull requests' }, mode: { type: 'string', enum: ['apply', 'report'], default: 'report' } } }"));
    expect(parsed.meta.args).toEqual({
      prs: { type: 'array', items: 'number', required: true, description: 'Pull requests' },
      mode: { type: 'string', enum: ['apply', 'report'], default: 'report' },
    });
  });

  it.each([
    ['a list', "['prs']", /meta.args maps each argument name/],
    ['an unknown type', "{ prs: { type: 'list' } }", /meta.args.prs.type/],
    ['a bad name', "{ 'two words': { type: 'string' } }", /an argument name is letters/],
    ['items on a string', "{ mode: { type: 'string', items: 'number' } }", /items is only for an 'array'/],
    ['enum on a boolean', "{ on: { type: 'boolean', enum: ['yes'] } }", /enum is for/],
    ['a default of the wrong type', "{ count: { type: 'integer', default: 1.5 } }", /default does not fit its type: args.count must be an integer/],
    ['a default outside the enum', "{ mode: { type: 'string', enum: ['a'], default: 'b' } }", /must be one of "a"/],
  ])('refuses args declared as %s', (_, args, message) => {
    expect(() => parseWorkflowScript(script('return 1', `{ name: 'x', description: 'd', args: ${args} }`))).toThrow(message);
  });

  it('refuses a concurrency outside 1 to 10', () => {
    expect(() => parseWorkflowScript(script('return 1', "{ name: 'x', description: 'd', concurrency: 0 }"))).toThrow(/meta.concurrency/);
  });

  it.each([
    ['no meta', 'return 1', /must start with export const meta/],
    ['a name with spaces', script('return 1', "{ name: 'Audit Routes', description: 'd' }"), /meta.name is required/],
    ['no description', script('return 1', "{ name: 'x' }"), /meta.description is required/],
    ['a computed meta', script('return 1', "{ name: 'x', description: String(1) + process }"), /plain object literal/],
    ['a syntax error', script('return (', undefined), /does not compile/],
    ['an import', script("import fs from 'node:fs'\nreturn 1"), /cannot import modules/],
    ['a phase missing from meta', script("phase('Verify')\nreturn 1"), /phase\("Verify"\) is not listed/],
  ])('refuses %s', (_, source, message) => {
    expect(() => parseWorkflowScript(source)).toThrow(message);
  });
});
