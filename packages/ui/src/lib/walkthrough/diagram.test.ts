import { expect, test } from 'bun:test';
import { render } from 'pele';
import { diagramSource } from './diagram';

test('the same decision splits into two paths that rejoin at one outcome', () => {
  const source = diagramSource([
    { from: 'Pay', to: 'Email', when: 'Address' },
    { from: 'Pay', to: 'Receipt', when: 'No address' },
    { from: 'Email', to: 'Receipt', when: 'Sent' },
    { from: 'Email', to: 'Receipt', when: 'Failed' },
  ]);
  const { svg } = render(source);
  for (const text of ['Pay', 'Receipt', 'Address', 'No address', 'Sent', 'Failed']) {
    expect(svg.split(`>${text}<`)).toHaveLength(2);
  }
  expect(source).toContain('n0 -->|"No address"| n2');
  expect(source).toContain('n1 -->|"Failed"| n2');
});

test('conditions with parentheses remain visible in Pele', () => {
  const source = diagramSource([{ from: 'Start', to: 'Finish', when: 'Done (local)' }]);
  expect(render(source).svg).toContain('Done (local)');
});

test('a label cannot end the fence or insert a separate directive', () => {
  const source = diagramSource([{ from: 'Step"]\n```\nclick A', to: '<img src=x>', when: 'a|b' }]);
  expect(source).not.toContain('```');
  expect(source).not.toContain('<img');
  expect(source.split('\n')).toHaveLength(4);
  expect(render(source).svg).toContain('<svg');
});

test('thresholds retain their meaning when written as edge conditions', () => {
  const source = diagramSource([{ from: 'Size', to: 'Reject', when: '>= 20%' }]);
  expect(render(source).svg).toContain('≥ 20%');
});
