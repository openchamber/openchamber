import './squadApi';
import React from 'react';
import { I18nProvider } from '@/lib/i18n';
import { LeadScope } from '@/components/chat/column/LeadScope';
import { ChildStoreManager } from '@/sync/child-store';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import { squads } from './squadFixtures';

const sessionId = squads[0].queue.sessionId;
const runtime = { childStores: new ChildStoreManager(), runtimeKey: 'fixture',
  currentDirectory: { get: () => '/fixture', subscribe: () => () => {} } };
const pools = squads.map(({ pool, queue }) => ({ ...pool, followUps: queue.tasks.filter(task => task.followUp) }));
const directions = ['Pages', 'T3'].map(title => ({
  id: title, title, line: '', sessions: [], results: [], state: title === 'Pages' ? 'closed' : 'active',
  poolIds: pools.filter(pool => pool.poolId.includes(title.toLowerCase())).map(pool => pool.poolId),
}));
const evidence = Array.from({ length: 40 }, (_, index) => ({
  id: String(index), title: `Pages check ${index + 1}`, source: 'session', at: 1760000000000, text: 'Check passed.', state: 'done',
}));
const data = { sessionId, pools, summary: '', evidence, decisions: [], refresh: {}, directions };

function Scene() {
  const [narrow, setNarrow] = React.useState(false);
  const [lead, setLead] = React.useState(sessionId);
  return <div style={{ height: '100vh', width: narrow ? 525 : '100vw' }} className="flex bg-background text-foreground"
    onKeyDownCapture={event => {
      if (event.key === 'F2') setNarrow(value => !value);
      if (event.key === 'F3') setLead('ses_other_lead');
    }}>
    <SyncRuntimeContext.Provider value={runtime}>
      <LeadScope overview={{ data: { ...data, sessionId: lead } }} sessionId={lead} directory="/fixture" count={0} news={[]} />
    </SyncRuntimeContext.Provider>
  </div>;
}

const back = { click: '[data-squad-back]' };
export default {
  Component: Scene, Provider: I18nProvider, theme: 'dark', viewport: [390, 844],
  steps: [
    { click: '[data-lead-all-squads]' }, { click: '[data-lead-pool="pool_pages_release_01"]' },
    { click: '[data-pool-task="pages-audit"]' }, { text: 'Findings' },
    { click: '[data-squad-followup="acceptance-run"]' }, { text: '126 tests passed' },
    { text: 'Audit finished Pages work' }, back, { text: 'Findings' }, back, back, { click: '[data-lead-pool="pool_t3_optimizations_01"]' },
    { click: '[data-lead-disclosure="goal"] button' }, { click: '[data-pool-task="verify-bundle"]' },
    { text: 'Full instructions' }, back, { expect: '[data-pool-task="verify-bundle"]' }, { text: 'Cut T3 transfer size' },
    { click: '[data-pool-task="measure-chat-switch"]' }, { text: 'Attempt 2' },
    { click: '[data-lead-disclosure="progress:1"] > button' }, { text: 'Collected the first browser sample.' },
    { click: '[data-lead-disclosure="progress:1"] div button' }, { click: '[data-lead-disclosure="progress:1"] pre' }, { text: 'browser.txt' },
    { click: '[data-lead-disclosure="progress:2"] > button' }, { text: 'Measured the clean session.' },
    { click: '[data-lead-disclosure="progress:2"] div button' }, { click: '[data-lead-disclosure="progress:2"] pre' }, { text: 'clean.txt' }, { text: 'Browser baseline: 94 ms' },
    { text: 'Second sample: 93 ms' }, { expect: '[data-lead-disclosure="progress:2"] pre' },
  ],
};
