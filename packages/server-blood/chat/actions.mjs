import { setTimeout as delay } from 'node:timers/promises';
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { actions, api, busy, calls, cases, checkBoard, commandReply, delivered, discarded, edited,
  editedReply, fileName, fileText, flow, handshake, interrupted, localEdit, login, managed,
  note, plans, profile, queued, release, released, root, scripts, sibling, squad, stopPrompt,
  team, token, tree, unfinished, wake, wakeSteps } from './fixtures.mjs';

export async function exerciseActions(client, sessions) {
  const {
    profileRequest, base, contextPaths, settingsPath, page, composer, control, project, posts,
    catalogs, contextChanges, checkProvider, taskChanges, browserContext, fileEvents,
    stopServer,
  } = client;
  const {
    startQuota, toolChannels, visible, restored, switchSession, button,
  } = sessions;
  const queuePath = `/api/message-queue/sessions/${restored[0]}/items`;
  const waitQueue = method => page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname.startsWith(queuePath));
  const expand = async () => {
    const activity = button('2 queued');
    await activity.waitFor();
    if (await activity.getAttribute('aria-expanded') === 'false') await activity.click();
    await page.locator('.oc-activity-card:not([inert]) [data-section="queue"] .oc-activity-heading[aria-expanded="true"]').waitFor();
  };
  await composer.fill(busy);
  await button('Send message').click();
  const add = async text => {
    await composer.fill(text);
    await button('Queue message').waitFor();
    const added = waitQueue('POST');
    await button('Queue message').click();
    const response = await added;
    assert.equal(response.status(), 200);
    const { itemId } = await response.json();
    assert.ok(itemId);
    if (text === discarded) await expand();
    await visible(text);
    return itemId;
  };
  const keepId = await add(queued);
  const dropId = await add(discarded);
  const loading = page.waitForResponse(r => new URL(r.url()).pathname === '/api/message-queue');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const snapshot = await (await loading).json();
  assert.deepEqual(snapshot.sessions.map(s => s.sessionId), [restored[0]]);
  assert.deepEqual(snapshot.sessions[0].items.map(i => i.id), [keepId, dropId]);
  await expand();
  await visible(queued);
  await visible(discarded);
  const remove = page.getByRole('button', { name: 'Remove from queue', exact: true }).last();
  await page.getByText(discarded, { exact: true }).first().hover();
  const deletion = waitQueue('DELETE');
  await remove.click();
  const deleted = await deletion;
  assert.equal(new URL(deleted.url()).pathname, `${queuePath}/${dropId}`);
  assert.equal(deleted.status(), 200);
  await page.getByText(discarded, { exact: true }).waitFor({ state: 'hidden' });
  await visible(queued);
  assert.equal(calls.filter(c => !c.title && c.phase === 'busy').length, 1);
  assert.ok(!calls.some(c => c.phase === 'queued' || c.discarded));
  release();
  await visible(released);
  await visible(delivered);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await visible(delivered);
  await visible(queued);
  assert.equal(await page.getByRole('button', { name: 'Remove from queue', exact: true }).count(), 0);
  await switchSession(cases[1]);
  for (const text of [busy, queued, discarded, delivered]) {
    assert.equal(await page.getByText(text, { exact: true }).filter({ visible: true }).count(), 0);
  }
  const deliveries = calls.filter(c => !c.title && c.phase === 'queued');
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].index, 0);
  assert.ok(!calls.some(c => c.discarded));
  assert.deepEqual(posts, [...restored, restored[0]]);
  const queue = { restored: 2, removed: 1, delivered: deliveries.length, isolated: true, clientReplays: 0 };
  const checkMcp = async persist => {
    const panel = page.locator('[data-work-status-section="mcp"]:visible').first();
    const toggle = panel.getByLabel('Toggle catalog');
    if (!await toggle.isVisible()) await panel.getByRole('button', { name: 'MCP', exact: true }).click();
    await panel.locator('[aria-label="Toggle catalog"][aria-checked="true"]').waitFor();
    for (const action of ['disconnect', 'connect']) {
      const [sent] = await Promise.all([
        page.waitForResponse(r => persist
          ? r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/config/mcp/catalog'
          : new URL(r.url()).pathname === `/api/experimental/mcp/catalog/${action}`),
        toggle.click(),
      ]);
      assert.equal(sent.status(), persist ? 200 : 204);
      if (persist) {
        const saved = JSON.parse(await readFile(`${root}/opencode.json`, 'utf8'));
        assert.equal(saved.mcp.servers.catalog.disabled === true, action === 'disconnect');
      }
      await panel.locator(`[aria-label="Toggle catalog"][aria-checked="${action === 'connect'}"]`).waitFor();
    }
  };
  const checkCatalogs = async () => {
    const commands = await catalogs.get('/api/command').data;
    const servers = await catalogs.get('/api/mcp').data;
    const integrations = await catalogs.get('/api/integration').data;
    assert.ok(commands.some(c => c.name === 'catalog-check'));
    assert.ok(servers.some(s => s.name === 'catalog'));
    assert.ok(integrations.some(i => i.id === 'fixture'));
    const integration = await profileRequest('/api/integration/fixture', 200);
    assert.equal(integration.data.id, 'fixture');
    await profileRequest('/api/integration/missing-catalog-provider', 404);
    await checkMcp(false);
    await composer.fill('/catalog-check');
    await page.getByText('Check command catalog', { exact: true }).first().click();
    const [send] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === `/api/session/${restored[0]}/command`),
      button('Send message').click(),
    ]);
    assert.ok(send.ok());
    await visible(commandReply);
    console.log('Catalogs: slash command executed, MCP disconnected and connected, provider listed');
  };
  await switchSession(cases[0]);
  await checkCatalogs();
  await switchSession(cases[1]);
  await writeFile(note, 'Original\n');
  await composer.fill(stopPrompt);
  await button('Send message').click();
  await visible(unfinished);
  const interrupt = page.waitForResponse(r => new URL(r.url()).pathname === `/api/session/${restored[1]}/interrupt`);
  await button('Stop generating').click();
  const stopped = await interrupt;
  assert.equal(stopped.status(), 200);
  assert.equal((await stopped.json()).interrupted, true);
  await Promise.race([interrupted.promise, delay(5000, false, { ref: false }).then(() => assert.fail('Provider still streaming'))]);
  await button('Stop generating').waitFor({ state: 'hidden' });
  console.log('Stop: interrupted the open model stream');
  const version = await page.evaluate(async () => (await fetch('/api/version')).json());
  const rewind = version.compatibility.capabilities.includes('api.session-revert-conversation-only.v1');
  if (!process.env.OCPROCESS_TEST_BINARY || process.env.OCPROCESS_TEST_BINARY.endsWith('.mjs')) {
    assert.ok(rewind, 'Bundled Core must support conversation-only rewind');
  }
  const bubble = text => page.locator('[data-user-message-bubble]:visible').filter({ hasText: text }).last();
  if (rewind) {
    await writeFile(note, localEdit);
    const path = `/api/session/${restored[1]}/revert`;
    const boundary = () => page.waitForResponse(r => new URL(r.url()).pathname === `${path}/conversation-only`);
    const stage = async () => {
      await bubble(stopPrompt).hover();
      const trigger = page.locator('[data-user-message-actions] button[aria-label="Revert to this message"]:visible').last();
      assert.equal(await trigger.getAttribute('aria-haspopup'), 'menu');
      await trigger.click();
      const staged = boundary();
      await page.getByText('Rewind conversation only', { exact: true }).click();
      const response = await staged;
      assert.equal(response.status(), 200);
      const { data } = await response.json();
      assert.equal(data.partID, 'openchamber:conversation-revert:v1');
      await bubble(stopPrompt).waitFor({ state: 'hidden' });
      await page.waitForFunction(text => [...document.querySelectorAll('#root [contenteditable=true], #root textarea')]
        .some(el => el.getClientRects().length && (el.value ?? el.innerText).trim() === text), stopPrompt);
      assert.equal(await readFile(note, 'utf8'), localEdit);
      return data.messageID;
    };
    const messageID = await stage();
    const restore = boundary();
    await button('Restore').click();
    const cleared = await restore;
    assert.equal(cleared.status(), 200);
    assert.deepEqual(cleared.request().postDataJSON(), { messageID, clear: true });
    await bubble(stopPrompt).waitFor();
    assert.equal(await readFile(note, 'utf8'), localEdit);
    assert.equal(await stage(), messageID);
    await composer.fill(edited);
    const replacement = page.waitForResponse(r => new URL(r.url()).pathname === `/api/session/${restored[1]}/prompt`);
    await button('Send message').click();
    assert.equal((await replacement).status(), 200);
    await visible(editedReply);
    assert.equal(await readFile(note, 'utf8'), localEdit);
    assert.ok(![...api].some(line => line.includes('/revert/stage')));
    console.log('Edit: conversation-only rewind, restore, rewind and send preserved project bytes');
  }
  const sessionCookie = (await page.context().cookies()).find(c => c.name.startsWith('oc_ui_session_'));
  assert.ok(sessionCookie?.httpOnly);
  const cookie = { cookie: `${sessionCookie.name}=${sessionCookie.value}` };
  const native = { authorization: `Bearer ${token}` };
  const source = restored[1];
  const sessionData = async id => (await profileRequest(`/api/session/${id}`, 200)).data;
  const objective = `Verify ${randomUUID()}`;
  const goal = { id: 'goal_source', objectiveFile: true, objective: '', status: 'active', tokensUsed: 0, turnsUsed: 0,
    createdAt: Date.now(), updatedAt: Date.now() };
  await profileRequest(`/api/goals/objective/${source}`, 200, { content: objective }, 'PUT');
  await profileRequest(`/api/openchamber/sessions/${source}/metadata`, 200, { patch: { openchamber: { goal } } });
  const pin = 'Pin into context (survives compaction)';
  const unpin = 'Unpin from context (will not survive compaction)';
  await page.getByText(cases[1].answer, { exact: true }).filter({ visible: true }).first().hover();
  await button(pin).click();
  await button(unpin).waitFor();
  if (rewind) {
    await page.getByText(editedReply, { exact: true }).first().hover();
    await button(pin).click();
    await page.getByRole('button', { name: unpin, exact: true }).nth(1).waitFor();
  }
  const forkPath = `/api/session/${source}/fork`;
  await profileRequest(forkPath, 400, { prompt: 'Owner-only envelope' });
  await profileRequest(forkPath, 400, { before: 'invalid' });
  const attempts = [];
  page.on('request', req => {
    if (new URL(req.url()).pathname === forkPath) attempts.push(req.postDataJSON());
  });
  const pinUpdate = () => page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/metadata/compare-and-set') &&
    r.request().postDataJSON().patch.openchamber?.context_obligatory_messages);
  await composer.fill('/fork');
  const [fullResponse, remapped] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === forkPath),
    pinUpdate(),
    button('Send message').click(),
  ]);
  assert.equal(fullResponse.status(), 200);
  const copy = (await fullResponse.json()).data;
  const checkFork = async (id, count) => {
    const info = await sessionData(id);
    const inherited = info.metadata.openchamber;
    assert.equal(info.fork.sessionID, source);
    assert.equal(inherited.goal.status, 'paused');
    assert.equal((await profileRequest(`/api/goals/objective/${id}`, 200)).content, objective);
    assert.equal(inherited.context_obligatory_messages.length, count);
    const history = (await profileRequest(`/api/session/${id}/message`, 200)).data;
    for (const pin of inherited.context_obligatory_messages) {
      assert.equal(pin.sessionID, id);
      assert.ok(history.some(message => message.id === pin.id));
    }
    return JSON.stringify(history);
  };
  assert.equal(remapped.status(), 200);
  await button(unpin).waitFor();
  await page.getByText(copy.title, { exact: true }).filter({ visible: true }).first().waitFor();
  assert.ok((await checkFork(copy.id, rewind ? 2 : 1)).includes(rewind ? editedReply : stopPrompt));
  const choose = async (control, label) => {
    const trigger = page.locator(`.model-controls__${control}:visible`).last();
    await trigger.click();
    await page.getByText(label, { exact: true }).filter({ visible: true }).first().click();
    await trigger.filter({ hasText: label }).waitFor();
  };
  await button('Manage session goal').click();
  const removed = page.waitForResponse(r => new URL(r.url()).pathname === `/api/openchamber/sessions/${copy.id}/metadata`);
  await button('Remove goal').click();
  assert.equal((await removed).status(), 200);
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal((await sessionData(copy.id)).metadata.openchamber.goal, undefined);
  await switchSession(cases[1], source);
  await page.getByText('Fork notice', { exact: true }).waitFor({ state: 'hidden' });
  await button(unpin).waitFor();
  assert.equal((await sessionData(source)).metadata.openchamber.goal.status, 'active');
  await page.route(`**${forkPath}`, route => route.fulfill({ status: 404, json: { _tag: 'SessionNotFoundError' } }), { times: 1 });
  await page.getByText(cases[1].answer, { exact: true }).filter({ visible: true }).first().hover();
  await button('Continue from this answer').click();
  const [success, partialPins] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === forkPath && r.ok()),
    pinUpdate(),
    page.getByText('Fork from here', { exact: true }).click(),
  ]);
  const partial = (await success.json()).data;
  assert.equal(partialPins.status(), 200);
  assert.equal(attempts.length, 3);
  assert.deepEqual(attempts[0], {});
  assert.ok(attempts[1].before?.startsWith('msg_'));
  assert.deepEqual(attempts[1], attempts[2]);
  const short = await checkFork(partial.id, 1);
  assert.ok(short.includes(cases[1].answer) && !short.includes(rewind ? edited : stopPrompt));
  console.log('Fork: full and partial, pin remap, goal and 404 retry');
  const origins = [base, `http://127.0.0.1:${new URL(base).port === '8080' ? 8081 : 8080}`, 'https://other.invalid', 'null', undefined];
  const matrix = {};
  for (const route of ['/api/global/event/ws', `/api/event/ws?directory=${encodeURIComponent(root)}`, '/api/terminal/ws']) {
    const rows = { cookie: [], native: [] };
    for (const origin of origins) {
      rows.cookie.push(await handshake(base, route, cookie, origin));
      rows.native.push(await handshake(base, route, native, origin));
    }
    assert.deepEqual(rows.cookie, [101, 403, 403, 403, 401]);
    assert.deepEqual(rows.native, [101, 403, 403, 403, 101]);
    matrix[route] = rows;
  }
  let observed = false;
  control.on('Network.webSocketWillSendHandshakeRequest', ({request}) => {
    const h = new Headers(request.headers);
    if (h.get('origin') === base && h.has('cookie') && !h.has('sec-fetch-site')) observed = true;
  });
  const refused = await page.evaluate(async ids => {
    const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/global/event/ws`);
    const closed = new Promise(resolve => socket.addEventListener('close', () => resolve(true), { once: true }));
    await new Promise((resolve, reject) => {
      socket.onmessage = event => { if (JSON.parse(event.data).type === 'ready') resolve(); };
      socket.onerror = () => reject(new Error('Authenticated WebSocket failed'));
      setTimeout(() => reject(new Error('No ready frame')), 5000);
    });
    let messages = 0;
    const signOut = await fetch('/auth/logout', { method: 'POST', credentials: 'include' });
    socket.onmessage = () => { messages++; };
    if (!await Promise.race([closed, new Promise(resolve => setTimeout(() => resolve(false), 3000))])) {
      throw new Error('Authenticated socket remained open after logout');
    }
    const statuses = [signOut.status];
    for (const path of ['/auth/session', ...ids.map(id => `/api/session/${id}/message`)]) {
      statuses.push((await fetch(path, { credentials: 'include', cache: 'no-store' })).status);
    }
    return { statuses, messages };
  }, restored);
  assert.ok(observed);
  assert.deepEqual(refused.statuses, [200, 401, 401, 401]);
  assert.equal(refused.messages, 0);
  for (const path of contextPaths) assert.ok(contextChanges.has(path.split('/').at(-1)), `Missing change for ${path}`);
  await profileRequest(contextPaths[0], 401);
  await profileRequest(`${contextPaths[1]}/notes`, 401, { body: 'Denied' });
  await profileRequest(settingsPath, 401, { fontSize: 118 }, 'PUT');
  for (const route of Object.keys(matrix)) {
    assert.equal(await handshake(base, route, cookie, base), 401);
    assert.equal(await handshake(base, route, native), 101);
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('input[type=password]').first().waitFor();
  const signIn = async () => {
    const password = page.locator('input[type=password]').first();
    await password.fill(login);
    await password.press('Enter');
    await composer.waitFor();
  };
  await signIn();
  const runActions = async (id, title, steps) => {
    const prompt = `${title} ${randomUUID()}`;
    const answer = `Checked ${randomUUID()}`;
    const results = [];
    scripts.set(prompt, { title, prompt, answer, results, steps });
    const idle = async () => !(await profileRequest('/api/session/active', 200)).data[id];
    for (let i = 0; i < 100 && !await idle(); i++) await delay(150);
    assert.ok(await idle(), title);
    await profileRequest(`/api/session/${id}/prompt`, 200, { text: prompt });
    for (let i = 0; i < 240; i++) {
      checkProvider();
      if (results.length === steps.length && await idle()) {
        scripts.delete(prompt);
        return results.map(result => result.data ?? result.error);
      }
      await delay(250);
    }
    assert.fail(`${title}: ${results.length}/${steps.length}, next ${steps[results.length]?.[0]}`);
  };
  const folders = async () => (await profileRequest('/api/session-folders', 200)).foldersMap;
  const taskPanel = page.locator('[data-work-status-section="tasks"]:visible');
  for (const [i, plan] of plans.entries()) {
    await button('New session').click();
    await composer.waitFor();
    const picker = page.locator('[data-fit-label="project"]:visible').first();
    const target = i ? 'Second project' : project.label;
    if (await picker.innerText() !== target) {
      await picker.click();
      await page.getByText(target, { exact: true }).last().click();
    }
    await visible('Local');
    await composer.fill(plan.prompt);
    await button('Send message').click();
    await visible(plan.answer);
    await taskPanel.getByText(plan.content, { exact: true }).waitFor();
    assert.ok(taskChanges.some(change => change.sessionId === posts.at(-1) && change.directory === (i ? sibling : root)
      && change.todos?.length === 1 && change.todos[0].content === plan.content && change.todos[0].status === 'pending'));
    await page.getByText(plans[1-i].content, { exact: true }).waitFor({ state: 'hidden' });
    if (process.env.CHAT_WORKFLOW && i === 0) {
      flow.owner = posts.at(-1);
      await composer.fill(flow.start);
      await button('Send message').click();
      await page.getByRole('button', { name: 'Run workflow', exact: true }).first().click();
      await visible('Which sample?');
      const other = (await profileRequest('/api/session', 200, { title: 'Other workflow owner',
        location: { directory: root }, model: { id: 'local', providerID: 'fixture' } })).data.id;
      await profileRequest(`/api/session/${other}/prompt`, 200, { text: flow.other });
      flow.otherId = other;
      console.log('Workflow paused in chat', flow.id);
    }
    if (process.env.CHAT_ACTIONS && i === 1) actions.sibling = posts.at(-1);
    if (process.env.CHAT_ACTIONS && i === 0) {
      await button('New session').click();
      await composer.waitFor();
      await composer.fill(actions.seed);
      await button('Send message').click();
      await visible(actions.seedAnswer);
      actions.source = posts.at(-1);
      await composer.fill(actions.start);
      await button('Send message').click();
      await visible(`Copied fixture/alternate: ${actions.branch}`);
      const [projects, models, history, , , fork, status, messages] = actions.results;
      assert.deepEqual(projects.data.projects.map(row => row.id), [project.id]);
      assert.deepEqual(models.data.favoriteModels[0], { providerID: 'fixture', modelID: 'alternate' });
      assert.equal(history.data.messages[0].text, actions.start);
      assert.equal(fork.data.promptDispatched, true);
      assert.equal(fork.data.dispatchedAsCommand, false);
      assert.equal(fork.data.sourceSessionId, actions.source);
      actions.copy = fork.data.sessionId;
      assert.equal((await sessionData(actions.copy)).model.id, 'alternate');
      assert.equal((await sessionData(actions.source)).model.id, 'local');
      assert.ok(['busy', 'idle'].includes(status.data.sessionStatus.type));
      assert.equal(messages.data.messages[0].text, actions.branch);
      console.log('Managed agent copied the selected history with a different model and denied both sibling requests');
      const peer = await browserContext.newPage();
      try {
        const peerNetwork = await browserContext.newCDPSession(peer);
        const peerFiles = [];
        await peerNetwork.send('Network.enable');
        peerNetwork.on('Network.eventSourceMessageReceived', ({ data }) => {
          if (data.includes('openchamber:file-open-request')) peerFiles.push(JSON.parse(data).properties);
        });
        const connected = () => peer.waitForResponse(response =>
          new URL(response.url()).pathname === '/api/openchamber/events' && response.status() === 200);
        const online = connected();
        await peer.goto(base, { waitUntil: 'domcontentloaded' });
        await online;
        await peer.locator('#root [contenteditable=true]:visible, #root textarea:visible').first().waitFor();
        const [missing, outside, opened] = await runActions(actions.source, 'Show route', [
          ['file.open', { path: 'No such route.txt' }, false],
          ['file.open', { path: `../${sibling.split('/').at(-1)}/${fileName}` }, false],
          ['file.open', { path: fileName }],
        ]);
        assert.match(missing.message, /not found/i);
        assert.match(outside.message, /unavailable|outside|forbidden|denied/i);
        assert.deepEqual(opened, { path: `${root}/${fileName}`, size: Buffer.byteLength(fileText), opened: true });
        await Promise.all([page, peer].map(async window => {
          await window.getByText(fileText, { exact: true }).filter({ visible: true }).first().waitFor();
          assert.equal(await window.getByText('Wrong project', { exact: true }).count(), 0);
        }));
        const expected = [{ directory: root, sessionId: actions.source, path: `${root}/${fileName}` }];
        assert.deepEqual(fileEvents, expected);
        assert.deepEqual(peerFiles, expected);
        const windows = [page, peer];
        await Promise.all(windows.map(async window => {
          const sidebar = window.getByRole('button', { name: 'Open sessions', exact: true }).first();
          if (await sidebar.getAttribute('aria-pressed') === 'false') await sidebar.click();
          await window.locator('[data-sidebar-row-key]:visible').first().waitFor();
        }));
        const sessionId = actions.copy;
        const folder = 'Trip folder';
        const [created, moved, linked, listing, done] = await runActions(actions.source, 'File trip', [
          ['folder.create', { name: folder }], ['folder.move', { sessionId, folder }],
          ['folder.move', { directory: tree, folder }], ['folder.list'],
          ['session.markDone', { sessionId }], ['folder.create', { directory: sibling, name: folder }, false],
        ]);
        actions.folder = created.folder.id;
        assert.equal(moved.target.sessionId, sessionId);
        assert.equal(linked.target.memberId, `worktree:${tree}`);
        assert.deepEqual(listing.folders.map(row => [row.name, row.memberCount]), [[folder, 2]]);
        assert.equal(done.inWork, false);
        assert.equal((await sessionData(sessionId)).metadata.openchamber.work.state, 'done');
        await Promise.all(windows.map(async window => {
          await window.locator('[data-sidebar-row-key]:visible').getByText(folder, { exact: true }).first().waitFor();
          await window.locator(`[data-sidebar-row-key*=":folder:"][data-sidebar-row-key$=":session:${sessionId}"]:visible`).first().waitFor();
        }));
        const reconnect = connected();
        await peer.reload({ waitUntil: 'domcontentloaded' });
        await reconnect;
        await peer.locator('#root [contenteditable=true]:visible, #root textarea:visible').first().waitFor();
        assert.deepEqual(peerFiles, expected, 'Reconnected windows must not replay file requests');
        actions.windows = 2;
      } finally { await peer.close(); }
      console.log('Both windows displayed the file and updated the folder live; session and checkout filed together');
    }
  }
  const selected = await profileRequest(settingsPath, 200);
  assert.equal(selected.lastDirectory, sibling);
  const wakeHistory = async id => (await profileRequest(`/api/session/${id}/message`, 200)).data;
  const scheduledPrompts = async () => (await wakeHistory(wake.target)).filter(row =>
    row.type === 'user' && row.text === `Scheduled task "Local reminder":\n\n${wake.run}`);
  const squadAlerts = async id => (await wakeHistory(id)).filter(row =>
    row.type === 'synthetic' && row.metadata?.source === 'openchamber-watch' && row.metadata.kind === 'alarm');
  const squadPrompt = async text => {
    await waitUntil(async () => !(await profileRequest('/api/session/active', 200)).data[squad.owner]);
    await profileRequest(`/api/session/${squad.owner}/prompt`, 200, { text });
  };
  const waitUntil = async (test, seconds = 30) => {
    const deadline = Date.now() + seconds * 1000;
    do {
      checkProvider();
      if (await test()) return;
      await delay(350);
    } while (Date.now() < deadline);
    if (process.env.CHAT_SQUAD) assert.fail(JSON.stringify({ calls: squad.calls, managed, notes: await squadAlerts(squad.owner) }).slice(-5000));
    assert.fail(JSON.stringify({ calls: wake.calls, target: wake.target ? await wakeHistory(wake.target) : undefined,
      history: wake.id ? (await wakeHistory(wake.id)).slice(0, 4) : undefined }).slice(0, 7000));
  };
  if (process.env.CHAT_SQUAD) {
    const newLead = async title => (await profileRequest('/api/session', 200, {
      title, location: { directory: root }, model: { id: 'local', providerID: 'fixture' },
      metadata: { openchamber: { lead: { at: Date.now() } } },
    })).data.id;
    squad.owner = await newLead('Squad owner');
    squad.other = await newLead('Independent lead');
    await squadPrompt(squad.start);
    await waitUntil(async () => (await squadAlerts(squad.owner)).some(row => row.text.includes('squad.accept')), 60);
    assert.equal(squad.dependent, 0);
    await squadPrompt(squad.accept);
    await waitUntil(async () => (await squadAlerts(squad.owner)).some(row => row.text.includes('Choose a color')), 60);
    assert.deepEqual([squad.author, squad.verifier, squad.dependent], [2, 2, 1]);
    assert.equal(squad.workerDenied, true);
    assert.equal(squad.results.find(result => result.action === 'squad.status').data.squadId, squad.id);
    assert.equal((await squadAlerts(squad.other)).length, 0);
    // A lead wakes for each decision and once per finished request, never per member.
    const alerts = await squadAlerts(squad.owner);
    assert.equal(alerts.length, 2, JSON.stringify(alerts));
    assert.ok(alerts.every(row => row.text.startsWith('Squad needs a decision.\n')), JSON.stringify(alerts));
    console.log('Squad: verified revision 2, dependent worker asked the owner for a decision');
    managed.ownerTitle = `Print owner ${randomUUID()}`;
    managed.peerTitle = `Insert owner ${randomUUID()}`;
    managed.owner = await newLead(managed.ownerTitle);
    managed.peer = await newLead(managed.peerTitle);
    const createPrint = async (id, title, outcome) => {
      const [created] = await runActions(id, title, [['squad.create', {
        squad: { outcome, authority: 'Select ink and equipment', approvedModels: ['fixture/local'], limit: 2 },
      }]]);
      assert.ok(created.squadId);
      return created.squadId;
    };
    managed.id = await createPrint(managed.owner, managed.ownerTitle, managed.first);
    await waitUntil(() => managed.runs.proof === 1);
    managed.otherId = await createPrint(managed.peer, managed.peerTitle, managed.second);
    await waitUntil(() => managed.runs.paper === 1);
    const item = `${managed.otherId}#1`;
    const wakeNote = `Collect insert ${randomUUID()}`;
    const [blocked, , wakeChoice] = await runActions(managed.peer, 'Check press queue', [
      ['squad.status', { squadId: managed.otherId, squad: { all: true } }],
      ['lead.wake', { item: `${managed.id}#1`, wakeOnDone: false }, false],
      ['lead.wake', { item, wakeOnDone: { note: wakeNote } }],
      ['squad.stop', { squadId: managed.id }, false],
    ]);
    assert.deepEqual(wakeChoice, { item, wakeOnDone: true });
    assert.ok(blocked.tasks.find(row => row.key === 'insert')?.waitingFor.some(reason =>
      reason.reason === 'resource' && reason.name === managed.resource), JSON.stringify(blocked));
    assert.equal(managed.runs.insert, undefined);
    managed.stopping = true;
    await runActions(managed.owner, 'Interrupt proof', [['squad.stop', { squadId: managed.id }]]);
    await waitUntil(() => managed.interrupted && managed.runs.insert === 1);
    await waitUntil(async () => (await squadAlerts(managed.peer)).some(row => row.text.includes(managed.insert)));
    assert.equal((await squadAlerts(managed.peer)).filter(row => row.text.includes(wakeNote) && row.text.includes(managed.insert)).length, 1);
    console.log('Two owners: independent work ran, a conflicting print waited for stop');
  }
  if (process.env.CHAT_WAIT) {
    const create = async title => (await profileRequest('/api/session', 200, {
      title, location: { directory: root }, model: { id: 'local', providerID: 'fixture' },
    })).data.id;
    wake.id = await create('Timer owner');
    wake.target = await create('Schedule target');
    wake.project = project.id;
    wake.due = Math.floor((Date.now() + 100000) / 60000) * 60000;
    wake.daily = new Date(wake.due).toISOString().slice(11, 16);
    wake.deadline = new Date(Date.now() + 600000).toISOString();
    await profileRequest(`/api/session/${wake.id}/prompt`, 200, { text: wake.start });
    await waitUntil(() => wake.results.length === wakeSteps().length);
    const listed = wake.results.find(r => r.action === 'wait.list').data;
    assert.ok(listed.sources.some(row => row.source === 'script'));
    assert.deepEqual(listed.waiting.map(w => w.waitId), [wake.script, wake.longScript, wake.timer]);
    await profileRequest(`/api/extension-waits/sessions/${wake.target}?waitId=${wake.script}`, 404, undefined, 'DELETE');
    const { DatabaseSync } = await import('node:sqlite');
    wake.automations = () => {
      const db = new DatabaseSync(`${profile}/opencode/data/opencode/opencode.db`, { readOnly: true });
      try { return db.prepare('select id from automation where session_id = ?').all(wake.id).map(row => row.id); }
      finally { db.close(); }
    };
    assert.equal(wake.automations().length, 2);
    await waitUntil(async () => (await scheduledPrompts()).length === 1);
    const [manual] = await scheduledPrompts();
    wake.manual = manual.id;
    assert.ok(manual.time.created < wake.due);
    const watch = async () => {
      const response = await fetch(`${base}/api/openchamber/sessions/${wake.id}/watch`, { headers: { ...native, 'x-opencode-directory': root } });
      assert.equal(response.status, 200);
      return response.json();
    };
    await waitUntil(async () => (await watch()).events.some(event => event.text.includes(wake.report)));
    assert.equal((await wakeHistory(wake.id)).filter(row => row.type === 'synthetic').length, 0);
    console.log('Registered tools: cancelled a timer and script, rejected sibling project and wrong session, two Core automations remain');
  }
  if (process.env.CHAT_QUOTA) await startQuota();
  if (process.env.CHAT_WORKFLOW && process.env.CHAT_WAIT) {
    await profileRequest(settingsPath, 200, { agentWorkflowAutoApprove: true }, 'PUT');
  }
  await profileRequest(settingsPath, 200, { mcpSwitchRuntimeOnly: false }, 'PUT');
  await page.goto('about:blank');
  await stopServer();
  if (checkBoard) {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(`${profile}/openchamber.sqlite`);
    try {
      db.prepare('INSERT INTO lead_reviews(owner,id,at,model,evidence,body) VALUES(?,?,?,?,?,?)').run(
        team.id, randomUUID(), Date.now(), 'fixture/local', JSON.stringify({ sources: [{ id: 'snapshot', kind: 'board', text: team.source }] }),
        JSON.stringify({ recommendations: [{ action: team.review, reason: team.decision, check: team.summary, evidenceIds: ['snapshot'] }] }));
      db.prepare(`INSERT INTO lead_strategy(owner,enabled,lastReview) VALUES(?,0,?)
        ON CONFLICT(owner) DO UPDATE SET lastReview=excluded.lastReview`).run(team.id, Date.now());
      const summary = { poolId: team.pool, goal: 'Verify saved reports', state: 'done', revision: 3,
        total: 1, done: 1, running: 0, blocked: 0 };
      const history = [team.first, team.second].map((text, index) => ({
        attempt: index + 1, model: 'fixture/local', report: { summary: text },
        spent: { tokens: 42, cost: 0.02, missing: false }, finishedAt: Date.now() - 1000 + index,
      }));
      const { poolId, goal, state, revision } = summary;
      const pool = { poolId, goal, state, revision, version: 1, owner: team.id, directory: root, roles: [], limit: 1, outbox: [],
        approvedModels: ['fixture/local'], knowledge: [], tasks: [{ key: 'verify', role: 'execute', brief: 'Check the report',
          state: 'done', attempts: 2, history, finishedAt: history[1].finishedAt, summary: team.second }] };
      db.prepare('INSERT INTO pools(id,owner,active,body,summary) VALUES(?,?,0,?,?)').run(
        team.pool, team.id, JSON.stringify(pool), JSON.stringify(summary));
    } finally { db.close(); }
  }
  if (process.env.CHAT_TEAM) assert.deepEqual(await toolChannels(), []);
  return { queue, checkMcp, rewind, bubble, native, source, sessionData, attempts, copy, checkFork,
    choose, partial, matrix, observed, refused, signIn, runActions, folders, taskPanel,
    selected, wakeHistory, scheduledPrompts, squadAlerts, squadPrompt, waitUntil };
}
