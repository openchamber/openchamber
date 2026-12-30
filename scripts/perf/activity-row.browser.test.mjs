import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CdpClient, createPageTarget, launchChrome, reservePort, resolveChrome, wait } from './cdp.mjs';
import { createFixtureDir, serveFixture } from './fixture-page.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOCALES = ['en', 'ar', 'de', 'es', 'fr', 'gl', 'he', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'tr', 'uk', 'zh-CN', 'zh-TW'];
const FONT = path.join(
  path.dirname(createRequire(path.join(repo, 'packages/ui/package.json')).resolve('pdfjs-dist/package.json')),
  'standard_fonts/LiberationSans-Regular.ttf',
);
const PHRASE_ROOM_PX = 10.5 * 13;
const LONG_PHRASE_ROOM_PX = 20 * 13;

const STUBBED = [
  /^@\/components\/(?:layout\/zoneInteractiveContext|connection\/.*|dictation\/.*|session\/.*|ui\/ProviderLogo)$/,
  /^@\/hooks\/(?:useAssistantStatus|useBackgroundSessionWork|useKeybind)$/,
  /^@\/lib\/(?:locations\/.*|dictation\/.*|sessionOperatorChild)$/,
  /^@\/stores\/(?:useProjectsStore|useConfigStore|useAutoReviewStore|useUIStore)$/,
  /^@\/lib\/source-control\/repositoryUrlMatcher$/,
  /^@\/sync\/(?:session-.*|pr-watch-sync|extension-waits-sync)$/,
  /^(?:\.\.?\/)+(?:column\/useShownSession|chatColumnSession)$/,
  /^\.\/(?:BackgroundConversation|SessionDocks|ShownSessionProvider|ContinueAsOwnSessionButton|ReadOnlyPromptBanner|ReadOnlySessionRows|useColumnPromptReadOnly)$/,
  /^\.\.\/(?:composer\/input\/useComposerPreferences|messageSelection\/MessageSelectionBar|SessionFolderMissingRow)$/,
];

async function createActivityRowFixture() {
  const fixture = createFixtureDir('activity-row');
  mkdirSync(path.join(fixture, 'public'));
  copyFileSync(FONT, path.join(fixture, 'public/sans.ttf'));
  writeFileSync(path.join(fixture, 'index.html'), `<!doctype html><html class="mobile-pointer"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:"OC Test Sans";src:url("/sans.ttf") format("truetype")}:root{--font-sans:"OC Test Sans"!important}</style></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>`);
  writeFileSync(path.join(fixture, 'stub.tsx'), `
    import React from 'react';
    import { create } from 'zustand';

    export const useScene = create(() => ({}));
    const nothing = () => null;
    const no = () => false;
    const store = (state) => (select) => select(state);
    const session = { sessionId: 'ses_fixture', directory: '/repo' };
    const shown = { session, early: false };
    const actions = { pinned: false };
    const run = { originalSessionID: 'ses_fixture', reviewSessionID: 'ses_review', directory: '/repo', status: 'running', step: 'implement' };

    export const useAssistantStatus = () => {
      const { phrase, model, working } = useScene();
      return {
        activeModel: model ? { providerId: 'p', modelId: model } : null,
        working: { isWorking: working, status: working ? { key: phrase } : null, isGenericStatus: false, isWaitingForPermission: false, abortActive: false, retryInfo: null, canBackground: working },
      };
    };
    export const useBackgroundSessionWork = () => nothing;
    export const useKeybind = nothing;
    export const ProviderLogo = ({ className }) => <span className={className} style={{ display: 'inline-block' }} />;
    export const useChatSessionSelection = () => session;
    export const useChatColumnActions = () => actions;
    export const useShownSession = () => shown;
    export const ShownSessionProvider = ({ children }) => children;
    export const useConfigStore = store({ providers: [], currentAgentName: undefined });
    export const useProjectsStore = store({ projects: [] });
    export const useSessionUIStore = store({ availableWorktreesByProject: new Map() });
    export const useUIStore = (select) => select({ shortcutOverrides: {}, openContextPanelTab: nothing, isMobile: useScene((scene) => scene.phone) });
    export const useAutoReviewStore = (select) => select({ run: useScene((scene) => scene.review) ? run : null, removeRun: nothing });
    export const selectAutoReviewRun = () => (state) => state.run;
    export const useRepositoryUrlMatcher = nothing;
    export const changeRequestTermOfUrl = () => 'pullRequest';
    export const changeRequestReferenceOfUrl = (_url, number) => '#' + number;

    export const ZoneClosingContext = React.createContext(false);
    export const ConversationContext = React.createContext({ detached: false, instance: null });
    export const ComposerPromptReadOnlyContext = React.createContext(false);
    export const ComposerRecordingSlotContext = React.createContext(null);
    export { nothing as ConnectionNoticeHost, nothing as BackgroundConversation, nothing as VoiceDestination, nothing as SessionDocks, nothing as MessageSelectionBar, nothing as ContinueAsOwnSessionButton, nothing as ReadOnlyPromptBanner, nothing as ReadOnlySessionRows, nothing as FolderGoneMoveButton, nothing as DictationStatusControls };
    export { nothing as abortCurrentOperation, nothing as readShownSessionId, nothing as useSelectedNestedSessionFolder, nothing as nodeIdOfLocation, nothing as useNodeMark, nothing as usePromptSession, nothing as useSlotComposerRecording, nothing as composerRadius, nothing as stopPrWatch, nothing as stopExtensionWaits };
    export { no as useChatActionUnavailable, no as isOperatorChildSession, no as useProjectFolderMissing, no as isSessionDirectoryAdmitted, no as useFolderGone, no as useSessionAwaitsDelete, no as useSlotHasComposerRecording };
  `);
  writeFileSync(path.join(fixture, 'chat-input.tsx'), `
    import { SessionActivity } from '@/components/chat/composer/ui/SessionActivity';
    import { AutoReviewStrip } from '@/components/chat/AutoReviewStrip';
    import { ExtensionWaitStrip } from '@/components/chat/ExtensionWaitStrip';
    import { PullRequestWatchStrip } from '@/components/chat/PullRequestWatchStrip';

    export const ChatInput = () => (
      <div style={{ position: 'relative', width: '100%', height: 48 }}>
        <SessionActivity enabled>
          <AutoReviewStrip />
          <PullRequestWatchStrip sessionId="ses_fixture" />
          <ExtensionWaitStrip sessionId="ses_fixture" />
        </SessionActivity>
      </div>
    );
  `);
  const imports = LOCALES.map((locale, index) => `import { dict as d${index} } from '@/lib/i18n/messages/${locale}';`).join('\n');
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { ComposerSlot } from '@/components/chat/column/ComposerSlot';
    import { useExtensionWaitsStore } from '@/sync/extension-waits';
    import { usePrWatchStore } from '@/sync/pr-watch';
    import { I18nContext } from '@/lib/i18n/react-context';
    import { formatTemplate } from '@/lib/i18n/format';
    import { useScene } from './stub';
    import '@/index.css';
    ${imports}

    const dicts = { ${LOCALES.map((locale, index) => `'${locale}': d${index}`).join(', ')} };
    const root = createRoot(document.getElementById('root'));
    const nothing = () => {};
    const many = (count, make) => new Map(count ? [['ses_fixture', Array.from({ length: count }, (_, index) => make(index))]] : []);
    let revision = 0;
    window.setScene = (scene) => flushSync(() => useScene.setState(scene));
    window.renderRow = ({ locale, returnShown = false, watches = 1, waitTitle = 'a colleague who reads the draft of the release announcement', scene }) => {
      const direction = locale === 'ar' || locale === 'he' ? 'rtl' : 'ltr';
      document.documentElement.dir = direction;
      document.documentElement.lang = locale;
      const i18n = { locale, direction, locales: [locale], setLocale() {}, label: (value) => value, t: (key, params) => formatTemplate(dicts[locale][key], params) };
      flushSync(() => {
        useScene.setState({ phrase: 'chat.agentStatus.command', model: 'opus', phone: true, working: true, review: true, ...scene });
        useExtensionWaitsStore.setState({ bySession: many(1, () => ({ waitId: 'w', sessionID: 'ses_fixture', directory: '/repo', source: 'kit/reply', extension: 'Wait Kit', title: waitTitle, label: null, startedAt: 1, status: 'waiting' })) });
        usePrWatchStore.setState({ bySession: many(watches, (index) => ({ sessionID: 'ses_fixture', directory: '/repo', url: 'https://example.com/pull/' + index, number: 5000 + index, title: '', status: 'pending', startedAt: 1 })) });
        root.render(<I18nContext.Provider key={++revision} value={i18n}>
          <main style={{ position: 'relative', height: 844 }}>
            <ComposerSlot attachComposerSlot={nothing} floatingComposer isDesktopExpandedInput={false} draftLayoutVisible={false} useCompactDraftLayout={false}
              draftPresentationExiting={false} showRiders showScrollToBottom={returnShown} sessionIsWorking onResumeToLatest={nothing} userOwnsScroll={returnShown}
              onStatusOverlayNode={nothing} promptReadOnly={false} messageSelectionActive={false} currentSessionId="ses_fixture" directory="/repo" isMobile
              spaceArchiveName={null} hideReturnToParent={false} sessionStatusType="busy" active onScreen scrollToBottomOnSend={nothing} />
          </main>
        </I18nContext.Provider>);
      });
    };

    const boxOf = (target) => {
      const { left, right, top, bottom, width, height } = target.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const textBox = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return boxOf(range);
    };
    const whole = (element) => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight;
    window.wordedEntries = () => [...document.querySelectorAll('.oc-activity-pill [data-activity-part] > span')].filter((label) => label.getBoundingClientRect().width > 0).length;
    window.measureRow = (returnShown) => {
      const chip = returnShown ? document.querySelector('[data-scroll-return]').parentElement : document.querySelector('.oc-status-chip');
      const phrase = chip.querySelector(returnShown ? '[data-scroll-return] > span:last-child > span' : '[role=status] > span:last-child');
      const pill = document.querySelector('.oc-activity-pill');
      const column = pill.closest('.chat-input-column');
      const more = pill.querySelector('.oc-activity-more');
      const parts = [...pill.querySelectorAll('[data-activity-part]')];
      return {
        chip: boxOf(chip), pill: boxOf(pill), column: column.clientWidth - 2 * parseFloat(getComputedStyle(column).paddingLeft),
        phrase: phrase.textContent, phraseWidth: textBox(phrase).width, phraseWhole: whole(phrase),
        pillWhole: pill.scrollWidth <= pill.clientWidth,
        shown: parts.filter((part) => part.getBoundingClientRect().width > 0).map((part) => part.dataset.activityPart),
        words: window.wordedEntries() > 0,
        folded: more.hidden ? null : more.textContent,
        arrow: pill.querySelector('[data-activity-arrow]').getAttribute('aria-label'),
        sections: [...document.querySelectorAll('.oc-activity-card > [data-section]')].map((section) => section.dataset.section),
      };
    };
    window.smallestGapDuring = async (scene) => {
      let gap = Infinity;
      window.setScene(scene);
      const until = performance.now() + 350;
      while (performance.now() < until) {
        const { chip, pill } = window.measureRow(false);
        gap = Math.min(gap, pill.left - chip.right);
        await new Promise(requestAnimationFrame);
      }
      return gap;
    };
    window.focusableInStatus = () => [...document.querySelectorAll('.oc-status-chip button')].map((button) => {
      button.focus();
      return document.activeElement === button;
    });
  `);
  const stub = path.join(fixture, 'stub.tsx');
  return { fixture, ...await serveFixture({ root: fixture, aliases: [
    { find: /^\.\.\/ChatInput$/, replacement: path.join(fixture, 'chat-input.tsx') },
    ...STUBBED.map((find) => ({ find, replacement: stub })),
  ] }) };
}

const centre = ({ top, bottom }) => (top + bottom) / 2;

function assertChips(row, where) {
  assert.ok(Math.abs(row.chip.height - row.pill.height) < 0.5, `both chips have one height, ${where}`);
  assert.ok(Math.abs(centre(row.chip) - centre(row.pill)) < 0.5, `both chips share a centre line, ${where}`);
  assert.ok(row.chip.right <= row.pill.left || row.pill.right <= row.chip.left, `the chips do not overlap, ${where}`);
  assert.ok(row.pillWhole && row.shown.length > 0, `the pill shows whole icons, ${where}`);
  assert.equal(row.words, false, `the pill shows icons while the agent works, ${where}`);
}

async function assertActivityRow(client, url) {
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const until = async (expression) => {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return;
      await wait(50);
    }
    assert.fail(`Timed out waiting for ${expression}`);
  };
  const settle = () => evaluate('document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))');
  const draw = async (scene) => {
    await evaluate(`window.renderRow(${JSON.stringify(scene)})`);
    await settle();
    return evaluate(`window.measureRow(${scene.returnShown === true})`);
  };
  const show = async (scene, text) => {
    await evaluate(`window.setScene(${JSON.stringify(scene)})`);
    await until(`document.querySelector('.oc-status-chip [role=status]')?.textContent === ${JSON.stringify(text)}`);
    await settle();
    return evaluate('window.measureRow(false)');
  };
  const load = async (width) => {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true });
    await client.send('Page.navigate', { url });
    await until('typeof window.renderRow === "function"');
    assert.ok(await evaluate('document.fonts.load(\'16px "OC Test Sans"\').then((faces) => faces.length)') > 0, 'the test font loads');
  };

  await client.send('Page.enable');
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

  for (const width of [360, 375]) {
    await load(width);
    for (const locale of LOCALES) {
      for (const returnShown of [true, false]) {
        const row = await draw({ locale, returnShown });
        const where = `${locale} ${returnShown ? 'return button' : 'status'} at ${width}px: ${JSON.stringify(row)}`;
        assert.equal(row.column, width - 24, `the row has the phone's width, ${where}`);
        assertChips(row, where);
        assert.deepEqual([row.shown, row.folded], [['review', 'watch'], '+1'], `the last entry folds into a count, ${where}`);
        if (row.phraseWidth <= PHRASE_ROOM_PX) assert.ok(row.phraseWhole, `the phrase shows whole, ${where}`);
        if (locale === 'en') assert.ok(row.phrase === 'Running a command' && row.phraseWhole, `the phrase shows whole, ${where}`);
        if (locale === 'en') assert.equal(row.arrow, 'Session activity, 1 more', `the arrow says what it folds, ${where}`);
        assert.deepEqual(row.sections, ['review', 'watch', 'wait'], `the card holds every entry, ${where}`);
      }
    }
  }

  const announced = async () => {
    const { nodes } = await client.send('Accessibility.getFullAXTree');
    return nodes.filter((node) => !node.ignored && node.role?.value === 'status').map((node) => node.name?.value);
  };
  await draw({ locale: 'en' });
  assert.deepEqual(await evaluate('window.focusableInStatus()'), [true, true], 'the visible status offers the card and the background button');
  await draw({ locale: 'en', returnShown: true });
  assert.deepEqual(await evaluate('window.focusableInStatus()'), [false, false], 'the status hidden behind the return button takes no focus');
  assert.ok((await announced()).includes('Running a command'), 'the hidden status is still announced');

  await load(390);
  const three = await draw({ locale: 'en' });
  assertChips(three, JSON.stringify(three));
  assert.deepEqual([three.shown, three.folded, three.phraseWhole], [['review', 'watch', 'wait'], null, true], `three entries fit beside the phrase: ${JSON.stringify(three)}`);

  await load(440);
  const named = await draw({ locale: 'en', watches: 0 });
  assertChips(named, JSON.stringify(named));
  assert.deepEqual([named.phrase, named.phraseWhole], ['Opus is running a command', true], `a phone names the model where it fits: ${JSON.stringify(named)}`);
  const change = async (phrase, text) => {
    const row = await show({ phrase }, text);
    assert.deepEqual([row.pill, row.shown], [named.pill, named.shown], `the pill stays as the phrase changes to "${text}"`);
  };
  await change('chat.agentStatus.thinking', 'Opus is thinking');
  await change('chat.agentStatus.secretRun', 'Running a command with secrets');
  await change('chat.agentStatus.thinking', 'Thinking');

  await client.send('Emulation.setDeviceMetricsOverride', { width: 812, height: 440, deviceScaleFactor: 2, mobile: true });
  await settle();
  const turned = await evaluate('window.measureRow(false)');
  assert.equal(turned.phrase, 'Opus is thinking', `the model comes back once the row is wider than where it was cut: ${JSON.stringify(turned)}`);

  // Below 600px on its short side a screen has the phone layout.
  const phoneWidth = (width) => client.send('Emulation.setDeviceMetricsOverride', { width, height: 590, deviceScaleFactor: 2, mobile: true });
  const oneWait = { locale: 'en', watches: 0, waitTitle: 'the build' };
  await load(472);
  await phoneWidth(480);
  await draw({ ...oneWait, scene: { model: null, review: false } });
  const drawnAs = new Set();
  for (let width = 480; width <= 620; width += 5) {
    await phoneWidth(width);
    await settle();
    const row = await evaluate('window.measureRow(false)');
    drawnAs.add(row.words ? 'words' : 'icons');
    const phraseRoom = row.column - 8 - row.pill.width - (row.chip.width - row.phraseWidth);
    if (row.words) assert.ok(phraseRoom >= LONG_PHRASE_ROOM_PX - 1, `the pill keeps words only beside 20em and the background button, at ${width}px: ${phraseRoom}`);
  }
  assert.deepEqual([...drawnAs], ['icons', 'words'], 'the widths cover both forms of the pill');
  const start = async (scene) => {
    await evaluate(`window.renderRow(${JSON.stringify({ ...scene, scene: { ...scene.scene, working: false } })})`);
    await settle();
    const idleWords = await evaluate('window.wordedEntries()');
    const working = await evaluate(`(window.setScene({ working: true }), new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve({ ...window.measureRow(false), worded: window.wordedEntries() })))))`);
    return { idleWords, working };
  };
  await load(472);
  await phoneWidth(472);
  const { working: started } = await start({ ...oneWait, scene: { model: 'claude-sonnet-4', review: false } });
  assert.deepEqual([started.words, started.phrase, started.phraseWhole, started.sections], [false, 'Claude Sonnet 4 is running a command', true, ['wait']], `a turn starts with icons beside the model: ${JSON.stringify(started)}`);
  const compacting = await show({ model: null }, 'Running a command');
  assert.deepEqual([compacting.pill, compacting.words, compacting.sections], [started.pill, false, ['wait']], 'the pill stays while a compaction reports no model');

  for (const width of [420, 640, 792, 1000]) {
    await load(width);
    const { idleWords, working } = await start({ locale: 'en', waitTitle: 'the build', scene: { phone: false, model: 'claude-sonnet-4', review: width < 1000 } });
    const where = `outside the phone layout at ${width}px: ${JSON.stringify({ idleWords, working })}`;
    assert.ok(working.phraseWhole && working.chip.right <= working.pill.left, `the phrase shows whole beside the pill, ${where}`);
    if (width === 420) assert.deepEqual([working.words, working.folded], [false, null], `a narrow chat turns to icons, ${where}`);
    else assert.ok(working.worded > 0 && working.worded <= idleWords, `a turn shortens the last entries and keeps words on the first, ${where}`);
    if (width === 1000) assert.equal(working.worded, idleWords, `a wide chat keeps every word that fits beside the phrase, ${where}`);
  }

  await client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  let modelReturns = 0;
  for (let width = 640; width <= 800; width += 10) {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true });
    const before = await draw({ ...oneWait, scene: { phone: false, phrase: 'chat.agentStatus.secretRun' } });
    const leaving = await evaluate('window.smallestGapDuring({ review: false })');
    const after = await evaluate('window.measureRow(false)');
    if (before.words && after.words && before.phrase !== after.phrase) modelReturns++;
    const arriving = await evaluate('window.smallestGapDuring({ review: true })');
    assert.ok(leaving >= 0 && arriving >= 0, `the chips stay apart in every frame as an entry leaves (${leaving}) and arrives (${arriving}), at ${width}px`);
  }
  assert.ok(modelReturns > 0, 'the model returned beside a pill that kept its words');
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}
test('the status and the activity pill share a phone\'s row whole in every locale, and a wider layout keeps the model where it fits', {
  skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 240_000,
}, async () => {
  const fixture = await createActivityRowFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await assertActivityRow(client, fixture.url);
  } finally {
    client?.close();
    if (browser && browser.exitCode === null) {
      const exited = once(browser, 'exit');
      browser.kill('SIGTERM');
      await Promise.race([exited, wait(3_000)]);
      if (browser.exitCode === null) browser.kill('SIGKILL');
    }
    await fixture.close();
  }
});
