import { describe, expect, test } from 'bun:test';

import { declaredInlineWidget, readInlineWidgetContent, runInlineWidgetAction } from './inline-widgets.js';

const widget = { name: 'CiRun', description: 'A CI run', args: ['id'], widget: { parts: [{ text: 'Build #{id}' }] }, content: { path: '/widgets/run' } };
const guest = (overrides = {}) => ({
  id: 'ci', name: 'CI', icon: 'apps', packageRoot: '/pkg', enabled: true,
  service: { entry: 'service/main.js', runtime: 'host' },
  inlineWidgets: [widget],
  capabilityGrants: ['service', 'inlineWidgets'],
  ...overrides,
});

describe('declaredInlineWidget', () => {
  test('finds a widget by name with exactly its args on an extension that may draw it and run its service', () => {
    expect(declaredInlineWidget(guest(), 'CiRun', { id: '1234' })?.widget).toBe(widget);
    expect(declaredInlineWidget(guest(), 'CiBranch', { id: '1234' })).toBeNull();
    expect(declaredInlineWidget(guest(), 'CiRun', {})).toBeNull();
    expect(declaredInlineWidget(guest(), 'CiRun', { id: '1', other: '2' })).toBeNull();
    expect(declaredInlineWidget(guest(), 'CiRun', { name: '1234' })).toBeNull();
  });

  test('refuses an extension that is off, not approved, or without the service', () => {
    expect(declaredInlineWidget(guest({ enabled: false }), 'CiRun', { id: '1' })).toBeNull();
    expect(declaredInlineWidget(guest({ capabilityGrants: ['service'] }), 'CiRun', { id: '1' })).toBeNull();
    expect(declaredInlineWidget(guest({ capabilityGrants: ['inlineWidgets'] }), 'CiRun', { id: '1' })).toBeNull();
    expect(declaredInlineWidget(guest({ service: undefined, capabilityGrants: ['inlineWidgets'] }), 'CiRun', { id: '1' })).toBeNull();
    expect(declaredInlineWidget(null, 'CiRun', { id: '1' })).toBeNull();
  });
});

describe('a widget from the service', () => {
  const answering = (status, body) => {
    const asked = [];
    return { asked, call: async (request) => { asked.push(request); return { status, body }; } };
  };
  const { guest: widgetGuest } = declaredInlineWidget(guest(), 'CiRun', { id: '1234' });

  test('posts the name and args to the content path and keeps an answer the host can draw', async () => {
    const drawn = { tone: 'success', parts: [{ icon: 'checkbox-circle-line' }, { text: 'Build #1234' }, { badge: 'passed', tone: 'success' }] };
    const service = answering(200, JSON.stringify(drawn));
    expect(await readInlineWidgetContent(widgetGuest, '/widgets/run', { name: 'CiRun', args: { id: '1234' } }, '/data', 1_000, undefined, service.call)).toEqual(drawn);
    expect(service.asked[0]).toMatchObject({ guestId: 'ci', method: 'POST', path: '/widgets/run', body: '{"name":"CiRun","args":{"id":"1234"}}' });
  });

  test('an answer that is not a widget, or a failed one, draws nothing from the service', async () => {
    for (const [status, body] of [[200, '{"parts":[]}'], [200, '{"parts":[{"text":"x","onclick":"y"}]}'], [200, 'not json'], [500, '{"parts":[{"text":"x"}]}']]) {
      expect(await readInlineWidgetContent(widgetGuest, '/widgets/run', { name: 'CiRun', args: { id: '1' } }, '/data', 1_000, undefined, answering(status, body).call)).toBeNull();
    }
  });

  test('an action posts its body and succeeds on a 2xx answer only', async () => {
    const done = answering(204, '');
    expect(await runInlineWidgetAction(widgetGuest, '/runs/rerun', { id: '1234' }, '/data', 1_000, undefined, done.call)).toBe(true);
    expect(done.asked[0]).toMatchObject({ path: '/runs/rerun', body: '{"id":"1234"}' });
    expect(await runInlineWidgetAction(widgetGuest, '/runs/rerun', undefined, '/data', 1_000, undefined, answering(409, '').call)).toBe(false);
  });
});
