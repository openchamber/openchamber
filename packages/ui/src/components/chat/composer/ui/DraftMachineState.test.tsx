import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@/lib/i18n';
import { MachineStateLine, AutoExplanation } from '@/components/machine-work/MachineStateLine';

test('draft picker explains the actual destination and current pressure', () => {
  const html = renderToStaticMarkup(<I18nProvider>
    <MachineStateLine activity={{ kind: 'running', count: 2 }} />
    <MachineStateLine activity={{ kind: 'unknown' }} />
    <AutoExplanation choice={{ target: { kind: 'node', nodeId: 'one', name: 'Studio' }, reason: 'pressure', passed: [] }} />
  </I18nProvider>);
  expect(html).toContain('2 agents running');
  expect(html).toContain('Unknown');
  expect(html).toContain('Studio');
  expect(html).toContain('all machines under pressure');
});
