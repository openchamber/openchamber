import React from 'react';
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionRowTooltipBody } from './SessionRowTooltipBody';
import type { TimelineRowProject } from './SessionTimelineRowBody';

import { I18nProvider } from '@/lib/i18n';

const render = (project: TimelineRowProject | null) => renderToStaticMarkup(
  <I18nProvider><SessionRowTooltipBody
    sessionTitle="Vakantiemedia · regie"
    updatedLabel="One minute ago"
    compactUpdatedLabel="1m"
    projectLabel="Media · Automatisering"
    project={project}
    branchLabel="main"
    branchPlace="machine"
    machineName="Ubuntu Server"
    branchPrIconColor={undefined}
    refLines={[]}
    trackerDirectory={null}
    guestMarks={[]}
    recap={null}
  /></I18nProvider>,
);

test('the hover card uses the project glyph and color alongside the branch and machine', () => {
  const html = render({ id: 'media', icon: 'tools', color: '#12a594' });
  expect(html).toContain('#oc-tools');
  expect(html).toContain('color:#12a594');
  expect(html).not.toContain('#oc-folder');
  expect(html).toContain('#oc-git-branch');
  expect(html).toContain('Ubuntu Server');
});

test('the hover card falls back to a folder when only the project label is available', () => {
  expect(render(null)).toContain('#oc-folder');
});
