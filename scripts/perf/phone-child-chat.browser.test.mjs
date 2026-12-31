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
const FONT = path.join(
  path.dirname(createRequire(path.join(repo, 'packages/ui/package.json')).resolve('pdfjs-dist/package.json')),
  'standard_fonts/LiberationSans-Regular.ttf',
);
const WIDTHS = [320, 360, 375, 390];
const INTERFACE_SIZES = [100, 125, 150];
const LONG_TITLE = 'Requests that keep retrying after the list closes and what the server answers to each of them meanwhile';

async function createChildChatFixture() {
  const fixture = createFixtureDir('phone-child-chat');
  mkdirSync(path.join(fixture, 'public'));
  copyFileSync(FONT, path.join(fixture, 'public/sans.ttf'));
  writeFileSync(path.join(fixture, 'index.html'), `<!doctype html><html class="mobile-pointer device-mobile"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:"OC Test Sans";src:url("/sans.ttf") format("truetype")}:root{--font-sans:"OC Test Sans"!important}</style></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>`);
  writeFileSync(path.join(fixture, 'server.ts'), `
    // Bootstrap stays pending, so the page owns the directory store's contents.
    window.requests = [];
    window.fetch = (input) => {
      const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
      window.requests.push(pathname);
      const message = pathname.match(/^\\/api\\/session\\/[^/]+\\/message\\/([^/]+)$/);
      if (!message) return new Promise(() => {});
      return Promise.resolve(Response.json({ data: { id: message[1], time: { created: 1 }, text: 'Keep the retry limit at three', type: 'user' } }));
    };
  `);
  writeFileSync(path.join(fixture, 'fixture.tsx'), `
    import './server';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
    import { ThemeSystemContext } from '@/contexts/theme-system-context';
    import { createTestRuntimeAPIs, testThemeContext } from '@/contexts/testing/appContexts';
    import { ReturnToParentButton } from '@/components/chat/column/ReturnToParentButton';
    import { ColumnStrips } from '@/components/chat/column/ColumnStrips';
    import { opencodeClient } from '@/lib/opencode/client';
    import { I18nContext } from '@/lib/i18n/react-context';
    import { formatTemplate } from '@/lib/i18n/format';
    import { dict as en } from '@/lib/i18n/messages/en';
    import { dict as ar } from '@/lib/i18n/messages/ar';
    import { dict as de } from '@/lib/i18n/messages/de';
    import { ComposerSlot } from '@/components/chat/column/ComposerSlot';
    import { ReadOnlyPhoneNotice } from '@/components/chat/column/ReadOnlyPhoneNotice';
    import { useSessionPromptReadOnly } from '@/components/chat/column/useColumnPromptReadOnly';
    import { createActivityRow } from '@/components/chat/composer/state/activityRow';
    import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
    import { DictationStatusControls } from '@/components/dictation/DictationStatusControls';
    import { ActivityRowContext } from '@/hooks/useActivityRow';
    import { ChatColumnActionsContext } from '@/components/chat/chatColumnSession';
    import { useFolderPresenceStore } from '@/lib/locations/folderPresence';
    import { useNodesStore } from '@/lib/locations/nodes-store';
    import { useGitStore } from '@/stores/useGitStore';
    import { useProjectsStore } from '@/stores/useProjectsStore';
    import { closeTopmostBackLayer } from '@/lib/mobileBackLayers';
    import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
    import { useSessionActivityTimingStore } from '@/sync/session-activity-timing';
    import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
    import { useExtensionWaitsStore } from '@/sync/extension-waits';
    import { useSessionsAwaitingDeleteStore } from '@/sync/session-optimistic-edits';
    import { MobileHeader } from '@/apps/MobileHeader';
    import { useSessionUIStore } from '@/sync/session-ui-store';
    import { useUIStore } from '@/stores/useUIStore';
    import { ChatColumnSessionContext } from '@/components/chat/chatColumnSession';
    import { SyncProvider } from '@/sync/sync-context';
    import { getSyncChildStores } from '@/sync/sync-refs';
    import '@/index.css';

    const dicts = { en, ar, de };
    const nothing = () => {};
    const runtime = Object.defineProperty(createTestRuntimeAPIs(), 'git', { value: null });
    const activityRow = createActivityRow();
    const recordingView = { status: 'recording', duration: 12, error: null, errorReason: null, partialTranscript: '' };
    const recordingActions = { finish: nothing, cancel: nothing, retry: nothing, discard: nothing, acceptPartial: nothing, subscribeLevel: () => nothing };
    const root = createRoot(document.getElementById('root'));
    const session = (id, title, rest = {}) => ({
      id, title, directory: '/repo', projectID: 'project', cost: 0, time: { created: Date.now(), updated: Date.now() },
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, ...rest,
    });
    const FOLDERS = { gone: '/work/retry-fix', outside: '/work/retry-fix', goneOnMachine: '/nodes/0123456789ab/work/retry-fix' };
    const LINKS = {
      worker: { kind: 'operator-child', parentID: 'ses_parent' },
    };
    const RECORDS = { agent: 'scout', model: { providerID: 'anthropic', id: 'claude-opus-5-6', variant: 'high' } };
    const bottomSession = ({ reason = 'subagent', known = true, agent, createdAt, turnMs, machine = false }) => ({
      directory: machine ? '/nodes/0123456789ab/work/app' : FOLDERS[reason] ?? '/repo',
      metadata: { openchamber: { ...LINKS[reason], ...(turnMs !== undefined && { turn: { endedAt: 5000, durationMs: turnMs } }) } },
      ...(createdAt !== undefined && { time: { created: createdAt, updated: 1, idle: 5000 } }),
      ...(known && RECORDS), ...(agent && { agent }),
    });
    const setBottomState = ({ reason, offline = false, branch = 'main', waits = false, project, startedAt, clock = '12h', busy = false, waitsOnSubagent = false }) => {
      useGlobalSessionStatusStore.setState({ activeSessionIds: new Set([...(busy ? ['ses_child'] : []), ...(waitsOnSubagent ? ['ses_grandchild'] : [])]) });
      useUIStore.setState({ timeFormatPreference: clock });
      useSessionActivityTimingStore.setState({ startedAt: new Map(startedAt === undefined ? [] : [['ses_child', startedAt]]) });
      useExtensionWaitsStore.setState({ bySession: new Map(waits ? [['ses_child', [{ waitId: 'w', sessionID: 'ses_child', directory: '/repo', source: 'kit/reply', extension: 'Wait Kit', title: 'a reply', label: null, startedAt: 1, status: 'waiting' }]]] : []) });
      const folder = FOLDERS[reason];
      useProjectsStore.setState({ projects: [{ id: 'project', path: '/repo', label: project }] });
      useFolderPresenceStore.setState({ missing: new Set(reason === 'gone' || reason === 'goneOnMachine' ? [folder] : []) });
      useNodesStore.setState({ nodes: new Map([['0123456789ab', { id: '0123456789ab', name: 'Studio', reach: 'online', projects: [{ directory: '/nodes/0123456789ab/work/app', name: 'app' }] }]]) });
      useSessionsAwaitingDeleteStore.setState({ ids: new Set(reason === 'deleted' ? ['ses_child'] : []) });
      useConnectionRecoveryStore.setState({ actionsUnavailable: offline });
      useGitStore.setState({ directories: new Map(branch ? [['/repo', { isGitRepo: true, status: { current: branch } }]] : []) });
    };
    const Slot = ({ bottom }) => {
      const { promptReadOnly } = useSessionPromptReadOnly({ currentSessionId: 'ses_child', effectiveSessionDirectory: '/repo', readOnly: false });
      window.promptReadOnly = promptReadOnly;
      if (bottom.recording) return (
        <ActivityRowContext.Provider value={activityRow}>
          <div data-composer-slot="floating" className="absolute inset-x-0 bottom-0">
            <div className="oc-mobile-composer border-t border-edge pb-4">
            <ReadOnlyPhoneNotice sessionId="ses_child" directory="/repo" folderInBanner={false} archivedSpace={false} text={en['chat.container.readOnlySubagentPromptBanner']} onStop={nothing}
              recording={<DictationStatusControls view={{ ...recordingView, status: bottom.recording, partialTranscript: 'words' }} actions={recordingActions} buttonClassName="size-8" />} />
            </div>
          </div>
        </ActivityRowContext.Provider>
      );
      return <ComposerSlot attachComposerSlot={nothing} floatingComposer isDesktopExpandedInput={false} draftLayoutVisible={false} useCompactDraftLayout
        draftPresentationExiting={false} showRiders showScrollToBottom={Boolean(bottom.scrolledUp)} sessionIsWorking={Boolean(bottom.working)} onResumeToLatest={nothing} userOwnsScroll={Boolean(bottom.scrolledUp)}
        onStatusOverlayNode={nothing} promptReadOnly messageSelectionActive={false} currentSessionId={bottom.chat ?? 'ses_child'} directory="/repo" isMobile
        spaceArchiveName={bottom.reason === 'archive' ? 'Billing' : null} hideReturnToParent={false} sessionStatusType={bottom.busy ? 'busy' : 'idle'} active onScreen scrollToBottomOnSend={nothing} />;
    };
    let revision = 0;
    window.opened = [];
    window.renderChat = ({ locale = 'en', size = 100, parent = ${JSON.stringify(LONG_TITLE)}, pins = false, lead = false, bottom = null, orphan = false, sameChat = false, parentLate = false, listLoaded = false }) => {
      if (!sameChat) revision++;
      const direction = locale === 'ar' ? 'rtl' : 'ltr';
      document.documentElement.dir = direction;
      document.documentElement.lang = locale;
      document.documentElement.style.fontSize = size + '%';
      const i18n = { locale, direction, locales: [locale], setLocale() {}, label: (value) => value, t: (key, params) => formatTemplate(dicts[locale][key], params) };
      const pinned = { context_obligatory_messages: [{ id: 'msg_1', sessionID: 'ses_child', createdAt: 1, role: 'user' }], project_context_pins: { notes: [], plans: [] } };
      const child = session('ses_child', 'Child', { metadata: { openchamber: pins ? pinned : {} }, ...(bottom && bottomSession(bottom)), ...(!orphan && { parentID: 'ses_parent' }) });
      const leadChat = session('ses_lead', 'Lead', { metadata: { openchamber: { lead: { at: 1, digest: { questions: [], news: [], suggestions: [], updatedAt: 1 } } } } });
      flushSync(() => {
        useUIStore.setState({ isMobile: true });
        useSessionUIStore.setState({ currentSessionId: 'ses_child' });
        if (bottom) setBottomState(bottom);
        useGlobalSessionsStore.setState({ hasLoaded: listLoaded, entityById: new Map(bottom ? [child, session('ses_grandchild', 'Grandchild', { parentID: 'ses_child' })].map((item) => [item.id, item]) : []) });
        root.render(<RuntimeAPIContext.Provider value={runtime}>
          <SyncProvider sdk={opencodeClient.getSdkClient()} directory="/repo">
            <ThemeSystemContext.Provider value={testThemeContext}>
              <I18nContext.Provider value={i18n}>
                <main key={revision} data-composer-bound="" className="relative flex flex-col" style={{ height: 700 }}>
                  <ReturnToParentButton sessionId="ses_child" directory="/repo" pinned={false} hidden={false} openSession={(id) => window.opened.push(id)} />
                  {/* A child is never a lead. The two rows meet while a tap on a lead waits for its chat: the strip is already the lead's. */}
                  <ChatColumnSessionContext.Provider value={{ sessionId: lead ? 'ses_lead' : 'ses_child', directory: '/repo' }}>
                    <ColumnStrips visible compact showPins readOnly draftOpen={false} sessionId="ses_child" directory="/repo" carriesDraft={false} canUnpin onReveal={nothing} />
                  </ChatColumnSessionContext.Provider>
                  <div data-transcript="" className="min-h-0 flex-1" />
                  {bottom ? <ChatColumnSessionContext.Provider value={{ sessionId: bottom.chat ?? 'ses_child', directory: '/repo' }}><Slot bottom={bottom} /></ChatColumnSessionContext.Provider> : null}
                </main>
                <MobileHeader onOpenSessions={nothing} onOpenWorkspace={nothing} />
              </I18nContext.Provider>
            </ThemeSystemContext.Provider>
          </SyncProvider>
        </RuntimeAPIContext.Provider>);
      });
      flushSync(() => getSyncChildStores().ensureChild('/repo', { bootstrap: false }).setState({
        session: [child, leadChat, ...(parentLate ? [] : [session('ses_parent', parent)]), session('ses_other', 'Other', { parentID: 'ses_parent', ...RECORDS })],
        permission: {},
        session_status: bottom?.busy ? { ses_child: { type: 'busy' } } : {},
        message: bottom?.known === false ? {} : { ses_child: [
          ...(bottom?.loadedTurn ? [{ id: 'msg_prompt', sessionID: 'ses_child', role: 'user', time: { created: 1 } }] : []),
          { id: 'msg_reply', sessionID: 'ses_child', role: 'assistant', providerID: 'anthropic', modelID: 'claude-opus-5-6', agent: 'scout', time: { created: 1 }, ...(bottom?.loadedTurn && { finish: bottom.loadedTurn.finish, time: { created: 1, completed: 1 + bottom.loadedTurn.ms } }) },
        ] },
      }));
    };

    const boxOf = (target) => {
      const { left, right, top, bottom, width, height } = target.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    window.measureTop = () => {
      const parent = document.querySelector('[data-parent-row]');
      const text = parent.querySelector('[dir=auto]');
      return {
        parent: { ...boxOf(parent), name: parent.getAttribute('aria-label') },
        header: { icon: boxOf(document.querySelector('header button svg')), title: boxOf(document.querySelector('header [dir=auto]')) },
        icon: boxOf(parent.querySelector('svg')),
        strips: [...document.querySelectorAll('[data-chat-strip]')].map(boxOf),
        transcript: boxOf(document.querySelector('[data-transcript]')),
        text: text && { ...boxOf(text), size: parseFloat(getComputedStyle(text).fontSize), cut: text.scrollWidth > text.clientWidth },
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    };
    const linesOf = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const tops = [...range.getClientRects()].map((rect) => Math.round(rect.top));
      return tops.filter((top, index) => tops.findIndex((other) => Math.abs(other - top) < 4) === index).length;
    };
    const textBoxOf = (element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const rects = [];
      while (walker.nextNode()) {
        if (walker.currentNode.parentElement.closest('.sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        rects.push(...range.getClientRects());
      }
      const [left, top] = ['left', 'top'].map((side) => Math.min(...rects.map((rect) => rect[side])));
      const [right, bottom] = ['right', 'bottom'].map((side) => Math.max(...rects.map((rect) => rect[side])));
      return { left, right, top, bottom, width: right - left, height: bottom - top };
    };
    window.measureBottom = () => {
      const notice = document.querySelector('[data-readonly-notice]');
      const slot = document.querySelector('[data-composer-slot]');
      const words = notice.querySelector('.oc-readonly-words');
      const sentence = words.querySelector('[data-readonly-reason]');
      const names = words.querySelector('[data-session-details-toggle]');
      const stop = [...notice.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === dicts[document.documentElement.lang]['chat.chatInput.actions.stopGeneratingAria']);
      const action = notice.querySelector('[data-slot=button]');
      const note = stop && document.getElementById(stop.getAttribute('aria-describedby'));
      const card = document.querySelector('[data-session-details]');
      const close = card?.querySelector('[data-session-details-close]');
      const focused = document.activeElement;
      return {
        line: { ...boxOf(slot.querySelector('.oc-mobile-composer') ?? notice), border: parseFloat(getComputedStyle(slot.querySelector('.oc-mobile-composer') ?? notice).borderTopWidth) },
        slot: boxOf(slot),
        header: document.querySelector('[data-parent-row]')?.getBoundingClientRect().bottom ?? 0,
        lock: boxOf(notice.lastElementChild.querySelector('svg')),
        names: names && { ...boxOf(names), text: names.textContent, button: names.tagName === 'BUTTON', expanded: names.getAttribute('aria-expanded'), icon: names.querySelector('use')?.getAttribute('href') ?? null },
        sentence: { ...boxOf(sentence.firstElementChild), text: sentence.firstElementChild.textContent, lines: linesOf(sentence.firstElementChild), size: parseFloat(getComputedStyle(sentence).fontSize) },
        stop: stop && { ...boxOf(stop), disc: boxOf(stop.firstElementChild), disabled: stop.disabled },
        note: note && { ...boxOf(note), text: note.textContent },
        action: action && { ...boxOf(action), text: action.textContent },
        recording: notice.children.length > 1 ? boxOf(notice.firstElementChild) : null,
        window: card && { ...boxOf(card), reach: card.scrollHeight, lines: [...card.children].map((line) => ({ ...textBoxOf(line.children[1]), text: (line.children[1].querySelector('.sr-only') ?? line.children[1]).textContent, seen: line.children[1].querySelector('[aria-hidden=true]')?.textContent })), close: { ...boxOf(close), icon: boxOf(close.querySelector('svg')), name: close.getAttribute('aria-label') }, mark: boxOf(card.querySelector('span')) },
        focus: focused === document.body ? 'body' : focused.matches('[data-session-details-toggle]') ? 'names' : focused.dataset.composerSlot ? 'slot' : focused.getAttribute('aria-label'),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    };
    window.measureAbove = () => {
      const notice = document.querySelector('[data-composer-slot] > .chat-input-column');
      notice.textContent = 'OpenCode is not answering';
      return { pill: boxOf(document.querySelector('.oc-activity-pill')), notice: boxOf(notice), line: boxOf(document.querySelector('.oc-mobile-composer')) };
    };
    window.askPermission = () => flushSync(() => getSyncChildStores().ensureChild('/repo', { bootstrap: false }).setState({ permission: { ses_child: [{ id: 'per_1', sessionID: 'ses_child', action: 'read', resources: ['notes.secret'], save: [], metadata: {} }] } }));
    window.back = () => closeTopmostBackLayer();
    window.windowName = () => { const card = document.querySelector('[data-session-details]'); return { role: card.getAttribute('role'), name: document.getElementById(card.getAttribute('aria-labelledby'))?.textContent, follows: card.closest('[data-session-details]') !== null && Boolean(document.querySelector('[data-session-details-toggle]').compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) }; };
    window.press = (selector) => document.querySelector(selector).click();
    window.says = (key, params) => formatTemplate(dicts[document.documentElement.lang][key], params);
    window.pressAt = (x, y) => document.elementFromPoint(x, y).closest('button')?.click();
  `);
  return { fixture, ...await serveFixture({ root: fixture }) };
}

const near = (left, right, slack = 0.5) => Math.abs(left - right) <= slack;

async function connect(client, url) {
  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
  const load = async (width) => {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height: 812, deviceScaleFactor: 2, mobile: true });
    await client.send('Page.navigate', { url });
    const deadline = Date.now() + 60_000;
    while (!await evaluate('typeof window.renderChat === "function"')) {
      assert.ok(Date.now() < deadline, 'the fixture loads');
      await wait(50);
    }
    await evaluate('document.fonts.load(\'16px "OC Test Sans"\').then(() => true)');
  };
  const settle = () => evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  const draw = async (scene) => {
    await evaluate(`window.renderChat(${JSON.stringify(scene)})`);
    await settle();
  };
  await client.send('Page.enable');
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const until = async (expression, what) => {
    const deadline = Date.now() + 10_000;
    while (!await evaluate(expression)) {
      assert.ok(Date.now() < deadline, what);
      await wait(20);
    }
  };
  return { client, evaluate, load, draw, settle, until };
}

async function assertParentRow({ evaluate, load, draw, until }) {
  for (const width of WIDTHS) {
    await load(width);
    for (const size of INTERFACE_SIZES) {
      for (const locale of ['en', 'ar']) {
        for (const [pins, lead] of [[false, false], [true, false], [false, true], [true, true]]) {
          await draw({ locale, size, pins, lead });
          await until(`document.querySelectorAll('[data-chat-strip]').length === ${1 + Number(pins) + Number(lead)}`, `each strip has its own row, ${locale} at ${width}px, pins ${pins}, lead ${lead}`);
          const top = await evaluate('window.measureTop()');
          const where = `${locale} at ${width}px and ${size}%, pins ${pins}, lead ${lead}: ${JSON.stringify(top)}`;
          assert.ok(near(top.parent.top, 0) && near(top.parent.width, width), `the way back is the first row and fills it, ${where}`);
          assert.ok(top.parent.height >= 36, `the row is a touch target, ${where}`);
          let bottom = 0;
          for (const strip of [...top.strips, top.transcript]) {
            assert.ok(near(strip.top, bottom), `the rows and the transcript follow one another, ${where}`);
            bottom = strip.bottom;
          }
          const start = locale === 'ar' ? 'right' : 'left';
          assert.ok(near(top.text[start], top.header.title[start]), `the parent's title starts where the chat's title does, ${where}`);
          assert.ok(near(top.icon.left + top.icon.right, top.header.icon.left + top.header.icon.right, 1), `the arrow stands under the header's first icon, ${where}`);
          assert.ok(top.parent.name.includes(LONG_TITLE), `the row's name holds its visible title, ${where}`);
          assert.ok(top.text.cut && near(top.text.size, 14 * size / 100, 0.1), `the title stays on one line at its size, ${where}`);
          assert.equal(top.overflow, 0, `nothing reaches past the screen, ${where}`);
        }
      }
    }
  }
  await load(375);
  await draw({ parentLate: true });
  const early = await evaluate(`(() => { const row = document.querySelector('[data-parent-row]'); return { text: row?.textContent, disabled: row?.disabled, transcript: document.querySelector('[data-transcript]').getBoundingClientRect().top } })()`);
  assert.deepEqual([early.text, early.disabled], ['Parent', true], 'the row waits for the parent, whose id the chat already names');
  await draw({ sameChat: true });
  assert.equal((await evaluate('window.measureTop()')).transcript.top, early.transcript, "the parent's title moves nothing when it arrives");
  await draw({ parentLate: true, listLoaded: true });
  assert.equal(await evaluate(`document.querySelector('[data-parent-row]') === null`), true, 'a parent the loaded list does not have leaves no row');
  await draw({ pins: true, lead: true });
  for (const [x, y] of [[2, 2], [373, 34]]) {
    await evaluate(`void (window.opened = [], window.pressAt(${x}, ${y}))`);
    assert.deepEqual(await evaluate('window.opened'), ['ses_parent'], `a tap at ${x},${y} goes to the parent`);
  }
}

const LONG_AGENT = 'release-notes-reviewer-with-a-very-long-name';
const LONG_BRANCH = 'feature/keepTheRetryLimitAtThreeWhenTheListClosesWhileRequestsAreStillRunning-and-then-some';
const LONG_PROJECT = 'an-extraordinarily-long-project-name-for-a-phone';
const NAMES = '[data-session-details-toggle]';
const WINDOW = '[data-session-details]';
const CLOSE = '[data-session-details-close]';

const middle = (box) => (box.top + box.bottom) / 2;
const overlaps = (left, right) => left.left < right.right - 0.5 && right.left < left.right - 0.5 && left.top < right.bottom - 0.5 && right.top < left.bottom - 0.5;

function assertBottom(shown, { size, width, rtl }, where) {
  const rem = 16 * size / 100;
  const start = rtl ? 'right' : 'left';
  const end = rtl ? 'left' : 'right';
  const fromEnd = (box) => (rtl ? box.left : width - box.right);
  assert.equal(shown.overflow, 0, `nothing reaches past the screen, ${where}`);
  assert.ok(near(shown.line.left, 0) && near(shown.line.width, width) && shown.line.border > 0, `the line runs over the full width, ${where}`);
  assert.equal(shown.names !== null, shown.sentence.size < 14 * size / 100 - 0.1, `the sentence is the smaller text under the names, ${where}`);
  assert.ok(near(shown.sentence.size, (shown.names ? 13 : 14) * size / 100, 0.1), `the sentence has its size, ${where}`);
  if (shown.names) {
    assert.ok(near(middle(shown.lock), middle(shown.names), 1), `the lock stands beside the names, ${where}`);
    assert.ok(near(shown.names[start], shown.sentence[start]) && shown.names.bottom <= shown.sentence.top + 0.5, `both lines start at one edge, ${where}`);
  }
  if (shown.stop) {
    assert.ok(near(fromEnd(shown.stop.disc), (12 + 14) * size / 100) && near(shown.slot.bottom - middle(shown.stop.disc), 40 * size / 100), `Stop stands where the closed message box has it, ${where}`);
    assert.ok(near(shown.stop.disc.width, 28 * size / 100) && shown.stop.width >= 35.9 && shown.stop.height >= 35.9, `Stop has the message box's size and is a touch target, ${where}`);
  }
  const actions = [shown.action, shown.stop].filter(Boolean);
  for (const action of actions) assert.ok(!overlaps(action, shown.sentence) && !(shown.names && overlaps(action, shown.names)), `no text runs under an action, ${where}`);
  const beside = actions.some((action) => action.top < shown.sentence.bottom - 0.5);
  if (beside) assert.ok(shown.sentence.lines <= 2, `a sentence beside an action takes two lines at most, ${where}`);
  else assert.ok(near(fromEnd(shown.sentence), (12 + 14) * size / 100), `a sentence without an action beside it has the full width, ${where}`);
  assert.ok(near(shown.sentence[end], shown.names?.[end] ?? shown.sentence[end]), `the names have the sentence's width, ${where}`);
}

function assertWindow(shown, { size, rtl }, where) {
  const card = shown.window;
  const [first, ...rest] = card.lines;
  const end = rtl ? 'left' : 'right';
  assert.ok(near(card.bottom, shown.line.top + shown.line.border - 8 * size / 100, 1.5) && card.top >= shown.header - 0.5, `the window stands between the parent's row and the line, ${where}`);
  assert.ok(card.close.width >= 35.9 && card.close.height >= 35.9, `the cross is a touch target, ${where}`);
  assert.ok(near(Math.abs(card[end] - card.close.icon[end]), 13 * size / 100, 1.5), `the cross is at the top end corner, ${where}`);
  const firstLine = 14 * size / 100 * 1.375;
  assert.ok(near(middle(card.close.icon), first.top + firstLine / 2, 2) && near(middle(card.close.icon), middle(card.mark), 1), `the cross is level with the first line, ${where}`);
  assert.ok(!overlaps(first, card.close), `the names wrap beside the cross, ${where}`);
  assert.ok(rest.every((line) => !overlaps(line, card.close.icon)), `the branch stays clear of the cross, ${where}`);
  assert.ok(card.reach >= card.lines.at(-1).bottom - card.top - 0.5, `what does not fit is reached by scrolling, ${where}`);
  for (const line of card.lines) assert.ok(line.left >= card.left && line.right <= card.right, `every text stays inside the window, ${where}`);
}

async function assertReadOnlyBottom({ client, evaluate, load, draw, settle, until }) {
  const shown = () => evaluate('window.measureBottom()');
  const press = async (selector) => {
    await evaluate(`window.press(${JSON.stringify(selector)})`);
    await settle();
  };
  const says = (key, params) => evaluate(`window.says(${JSON.stringify(key)}, ${JSON.stringify(params ?? {})})`);
  for (const width of WIDTHS) {
    await load(width);
    for (const size of INTERFACE_SIZES) {
      for (const locale of ['en', 'de', 'ar']) {
        const layout = { size, width, rtl: locale === 'ar' };
        const at = `${locale} at ${width}px and ${size}%`;
        const check = async (what, bottom) => {
          await draw({ locale, size, bottom });
          const drawn = await shown();
          assertBottom(drawn, layout, `${what}, ${at}: ${JSON.stringify(drawn)}`);
          return drawn;
        };
        const running = await check('running', { busy: true });
        assert.equal(running.names.text, 'scout · Claude Opus 5.6', `the names show, ${at}`);
        if (locale === 'en' && width >= 375 && size === 100) assert.ok(running.sentence.lines === 1 && running.stop.top < running.sentence.bottom, `the sentence fits on one line beside Stop, ${at}`);
        const finished = await check('finished', {});
        assert.equal(finished.stop, undefined, `a finished chat has no Stop, ${at}`);
        await check('a worker', { reason: 'worker', busy: true });
        const gone = await check('its folder gone', { reason: 'gone' });
        assert.equal(gone.action.text, await says('chat.folderMissing.action'));
        await check('its folder gone while it runs', { reason: 'gone', busy: true });
        const offline = await check('offline', { busy: true, offline: true });
        assert.deepEqual([offline.stop.disabled, offline.note.text], [true, await says('connection.unavailable.reconnectToStop')], `Stop says why it is off, ${at}`);
        assert.ok(offline.note.top >= offline.sentence.bottom - 0.5 && !overlaps(offline.note, offline.stop), `the explanation has a line of its own, ${at}`);
        const recorded = await check('recording', { recording: 'recording', busy: true });
        assert.ok(recorded.recording.bottom <= recorded.names.top + 0.5, `a running dictation keeps its controls above the names, ${at}`);

        for (const agent of [undefined, LONG_AGENT]) {
          const closed = await check('closed', { busy: true, agent, branch: LONG_BRANCH, project: agent && LONG_PROJECT });
          await press(NAMES);
          const open = await shown();
          const where = `${agent ?? 'scout'}, ${at}: ${JSON.stringify(open)}`;
          assertBottom(open, layout, where);
          assertWindow(open, layout, where);
          assert.deepEqual([open.names, open.sentence, open.stop], [{ ...closed.names, expanded: 'true' }, closed.sentence, closed.stop], `the bottom stays as it was while the window is open, ${where}`);
          assert.equal(open.names.icon, '#oc-information', `the icon beside the names stays the same, ${where}`);
          assert.equal(open.window.lines[0].text, `${agent ?? 'scout'} · Claude Opus 5.6 / high`);
          assert.ok(open.window.lines[1].text.startsWith(agent ? LONG_PROJECT : 'repo') && open.window.lines[1].text.endsWith(LONG_BRANCH), `the project and the branch show in full, ${where}`);
          assert.equal(open.window.lines.length, 3, `the start time is the last line, ${where}`);
          assert.equal(open.window.close.name, await says('dialog.common.actions.close'));
        }
      }
    }
  }

  await load(375);
  const folder = { name: 'retry-fix' };
  for (const [reason, key, params, { names = true, stop = true } = {}] of [
    ['archive', 'spaces.archive.readOnlyBanner', { name: 'Billing' }, { stop: false }],
    ['deleted', 'sessions.sidebar.session.delete.success'],
    ['gone', 'chat.container.readOnlyFolderMissingBanner', folder],
    ['goneOnMachine', 'chat.container.readOnlyFolderMissingBannerOnMachine', { ...folder, machine: 'Studio' }],
    ['outside', 'chat.container.readOnlyFolderOutsideBanner', folder],
    ['worker', 'chat.container.readOnlyOperatorChildPromptBanner'],
    ['subagent', 'chat.container.readOnlySubagentPromptBanner'],
  ]) {
    await draw({ bottom: { reason, busy: true } });
    const drawn = await shown();
    assertBottom(drawn, { size: 100, width: 375, rtl: false }, `${reason}: ${JSON.stringify(drawn)}`);
    assert.equal(drawn.sentence.text, await says(key, params), `${reason} has its sentence`);
    assert.deepEqual([Boolean(drawn.stop), Boolean(drawn.names)], [stop, names], `${reason} has its Stop and names`);
    if (reason !== 'archive') assert.equal(await evaluate('window.promptReadOnly'), true, `${reason} takes no prompts`);
  }

  await draw({ bottom: { known: false } });
  const bare = await shown();
  assertBottom(bare, { size: 100, width: 375, rtl: false }, `nothing known: ${JSON.stringify(bare)}`);
  assert.equal(bare.names, null, 'with neither agent nor model known only the sentence shows');

  const factsOf = async (bottom) => {
    await draw({ bottom });
    await press(NAMES);
    return (await shown()).window.lines.slice(1).map((line) => line.text);
  };
  const hour = 3_600_000;
  const now = await evaluate('Date.now()');
  const timeOf = (at, options) => evaluate(`new Date(${at}).toLocaleString('en-US', ${JSON.stringify({ hour: 'numeric', minute: '2-digit', ...options })})`);
  assert.deepEqual(await factsOf({ createdAt: now, turnMs: 372_000 }), ['repo · Branch: main', `Started ${await timeOf(now, { hour12: true })} · Last turn took 6m 12s`], 'a finished chat says how long its last turn took');
  assert.equal((await shown()).window.lines[1].seen, 'repo · main', 'the line is seen without the word a screen reader hears, and read out once');
  assert.match((await factsOf({ createdAt: now, loadedTurn: { ms: 371_700, finish: 'stop' } }))[1], / · Last turn took 6m 12s$/, 'a chat opened after its turn takes the time from the messages, rounded as under the reply');
  assert.doesNotMatch((await factsOf({ createdAt: now, loadedTurn: { ms: 371_700, finish: 'error' } }))[1], /Last turn/, 'a turn without a finished reply has no time, as under the reply');
  const yesterday = now - 25 * hour;
  assert.deepEqual(await factsOf({ createdAt: yesterday, clock: '24h', branch: null }), ['repo', `Started ${await timeOf(yesterday, { hour12: false, month: 'short', day: 'numeric' })}`], 'an earlier day adds its date, in the clock of the settings');
  assert.match((await factsOf({ createdAt: now, busy: true, startedAt: now - 14 * 60_000 }))[1], / · Active for 14m \d+s$/, 'a running chat says how long this turn runs');
  assert.match((await factsOf({ createdAt: now, waitsOnSubagent: true, startedAt: now - 14 * 60_000, turnMs: 372_000 }))[1], / · Active for 14m \d+s$/, 'a turn that waits on a subagent of its own is still open');
  const before = (await shown()).window.lines[2].text;
  await wait(1_200);
  assert.notEqual((await shown()).window.lines[2].text, before, 'the time goes on while the window is open');
  const remote = await factsOf({ createdAt: now, machine: true });
  assert.ok(remote.includes('Machine: Studio'), `a chat on another machine names it: ${JSON.stringify(remote)}`);

  await draw({ bottom: {} });
  await press(NAMES);
  const { height } = (await shown()).window;
  const withoutCross = await evaluate(`(() => { document.querySelector('${CLOSE}').style.display = 'none'; return document.querySelector('${WINDOW}').getBoundingClientRect().height })()`);
  assert.equal(height, withoutCross, 'the cross makes a window with short names no taller');

  const closed = async (how) => assert.equal((await shown()).window, null, `${how} closes the window`);
  await draw({ bottom: { busy: true, waits: true } });
  await press(NAMES);
  await press(CLOSE);
  await closed('the cross');
  assert.equal((await shown()).focus, 'names', 'the cross gives the focus back to the names');
  await press(NAMES);
  await press(NAMES);
  await closed('a second tap on the names');
  await press(NAMES);
  await press('[data-transcript]');
  await closed('a tap outside');
  await press(NAMES);
  await evaluate(`document.querySelector('${CLOSE}').focus()`);
  for (const type of ['rawKeyDown', 'keyUp']) await client.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await settle();
  await closed('Escape');
  assert.equal((await shown()).focus, 'names', 'Escape gives the focus back to the names');

  await draw({ bottom: { busy: true } });
  await press(NAMES);
  assert.deepEqual(await evaluate('window.windowName()'), { role: 'group', name: 'scout · Claude Opus 5.6', follows: true }, 'the window comes after the names and is named by them');
  for (const inside of ['[data-readonly-notice] svg', '[data-readonly-reason]']) {
    await evaluate(`document.querySelector('${inside}').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
    await settle();
    await closed(`a tap on ${inside}`);
    await press(NAMES);
  }
  await evaluate('void (window.requests.length = 0)');
  await press('[data-readonly-notice] button:has(> .oc-action-disc)');
  await closed('Stop');
  await until(`window.requests.some((path) => path.includes('ses_child'))`, 'Stop still stops the chat');

  for (const orphan of [false, true]) {
    await draw({ bottom: { reason: orphan ? 'gone' : 'subagent' }, orphan });
    await press(NAMES);
    assert.equal(await evaluate('window.back()'), true, 'Android Back closes the window first');
    await settle();
    await closed('Android Back');
    assert.equal(await evaluate('window.back()'), false, 'and is free again');
  }

  await draw({ bottom: {} });
  await press(NAMES);
  await draw({ bottom: { chat: 'ses_other' }, sameChat: true });
  assert.equal((await shown()).names.text, 'scout · Claude Opus 5.6', 'the other chat has names too');
  await closed('a switch to another chat');

  await draw({ bottom: { busy: true, working: true } });
  await until(`document.querySelector('.oc-status-chip')?.textContent.trim()`, 'the status shows');
  await draw({ bottom: { busy: true, working: true, scrolledUp: true }, sameChat: true });
  await until(`document.querySelector('[data-scroll-return]')?.textContent.trim()`, 'the return button says what the agent does');
  const back = await evaluate(`document.querySelector('[data-scroll-return]').textContent`);
  assert.ok(!back.includes('Opus'), `the return button leaves the model to the bottom: ${back}`);
  await draw({ bottom: { busy: true, working: true }, sameChat: true });
  await until(`document.querySelector('.oc-status-chip')?.textContent.trim()`, 'the status shows again');
  const chip = await evaluate(`document.querySelector('.oc-status-chip').textContent`);
  assert.ok(!chip.includes('Opus'), `the status leaves the model to the bottom: ${chip}`);

  await draw({ bottom: { busy: true, waits: true } });
  const cardOpen = () => evaluate(`document.querySelector('[data-activity-arrow]').getAttribute('aria-expanded')`);
  await press('[data-activity-arrow]');
  assert.equal(await cardOpen(), 'true');
  await press(NAMES);
  assert.deepEqual([await cardOpen(), Boolean((await shown()).window)], ['false', true], "opening the window closes the activity pill's card");
  await evaluate(`document.querySelector('${CLOSE}').focus()`);
  await evaluate('window.askPermission()');
  await settle();
  assert.equal(await cardOpen(), 'true', 'a permission opens the card by itself');
  await closed('a card that opens by itself');
  assert.equal((await shown()).focus, 'names', 'the focus of the window goes back to the names');
  await press('[data-transcript]');

  const tapped = await shown();
  for (const y of [tapped.names.top - 6, tapped.names.bottom + 9]) {
    await evaluate(`window.pressAt(${tapped.names.left + 10}, ${y})`);
    await settle();
    assert.ok((await shown()).window, `a tap at ${y} reaches the names, a target of 36px: ${JSON.stringify(tapped.names)}`);
    await press(CLOSE);
  }

  await client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await draw({ bottom: { busy: true, waits: true } });
  await press('[data-activity-arrow]');
  await until(`getComputedStyle(document.querySelector('.oc-activity-card')).opacity === '1'`, 'the card is fully there');
  await evaluate(`void (window.frames = [], window.sample = () => {
    const [card, details] = ['.oc-activity-card', '${WINDOW}'].map((selector) => { const element = document.querySelector(selector); return element ? Number(getComputedStyle(element).opacity) : 0; });
    window.frames.push([card, details, parseFloat(getComputedStyle(document.querySelector('${WINDOW}') ?? document.body).translate.split(' ')[1] ?? 0)]);
    if (details < 1) requestAnimationFrame(window.sample);
  }, requestAnimationFrame(window.sample))`);
  const { names } = await shown();
  // React handles a real tap's listeners one by one, a scripted click's all at once.
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: names.left + 20, y: middle(names) }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await until(`window.frames.at(-1)[1] === 1`, 'a tap on the names brings the window');
  const frames = await evaluate('window.frames');
  assert.ok(frames.some(([card]) => card === 1) && frames.some(([, details]) => details > 0 && details < 1), `the window fades in after the card: ${JSON.stringify(frames)}`);
  assert.ok(frames.some(([, , rise]) => rise > 0 && rise < 4), `the window rises a little as it comes: ${JSON.stringify(frames)}`);
  assert.ok(frames.every(([card, details]) => card === 0 || details === 0), `card and window never show through each other: ${JSON.stringify(frames)}`);
  await client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

  await draw({ bottom: { busy: true, offline: true, waits: true } });
  const above = await evaluate('window.measureAbove()');
  assert.ok(above.pill.bottom <= above.notice.top && above.notice.bottom <= above.line.top + 0.5, `the pill stands above a connection notice and the line: ${JSON.stringify(above)}`);

  await draw({ bottom: { busy: true } });
  await evaluate(`document.querySelector('[data-readonly-notice] button:last-of-type:not(${NAMES})').focus()`);
  await draw({ bottom: { busy: false }, sameChat: true });
  await settle();
  assert.equal((await shown()).focus, 'slot', 'the focus goes to the composer slot when Stop leaves');
}

let chrome;
try {
  chrome = resolveChrome(process.env.OPENCHAMBER_TEST_CHROME);
} catch (error) {
  if (process.env.OPENCHAMBER_TEST_CHROME) throw error;
}
test('a child chat on a phone', { skip: !chrome && 'Set OPENCHAMBER_TEST_CHROME to run the browser regression', timeout: 240_000 }, async (context) => {
  const fixture = await createChildChatFixture();
  let browser;
  let client;
  try {
    const port = await reservePort();
    browser = launchChrome({ chrome, port, profileDir: path.join(fixture.fixture, 'profile'), headless: true, extraArgs: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const target = await createPageTarget(port);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    const page = await connect(client, fixture.url);
    await context.test('the parent row stands above the transcript, the lead strip and the pinned row', () => assertParentRow(page));
    await context.test('a chat that takes no prompts ends in a line with the names, the reason and Stop, and a window opens from the names', () => assertReadOnlyBottom(page));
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
