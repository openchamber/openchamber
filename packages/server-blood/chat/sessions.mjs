import { setTimeout as delay } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { api, attachment, binary, calls, cases, checkBoard, continued, digest, firstBlock, listenerPid,
  login, nextReply, noticeText, profile, quota, resume, root, scheduled, sibling, stopPrompt,
  team, unfinished } from './fixtures.mjs';

export async function exerciseSessions(client) {
  const {
    profileRequest, base, serverEnv, phones, contextPaths, settingsPath, page, composer, sockets,
    socketReadyAt, control, frames, notices, completed, project, phoneAlerts, posts, browser,
  } = client;
  const teamHistory = async () => (await profileRequest(`/api/session/${team.id}/message`, 200)).data;
  const startQuota = async () => {
    const integrations = await profileRequest('/api/integration', 200);
    assert.ok(integrations.data.some(row => row.id === 'wafer.ai'));
    await profileRequest('/api/integration/wafer.ai/connect/key', 204, { key: 'synthetic-quota' });
    const create = async title => (await profileRequest('/api/session', 200, {
      title, location: { directory: root }, model: { id: 'local', providerID: 'fixture' },
    })).data.id;
    quota.owner = await create('Usage owner');
    quota.other = await create('Other chat');
    await profileRequest(`/api/session/${quota.owner}/prompt`, 200, { text: quota.prompt });
    const deadline = Date.now() + 30000;
    while (!quota.failure && quota.results.length < 6 && Date.now() < deadline) await delay(150);
    assert.equal(quota.results.length, 6, quota.failure);
    const usage = quota.results[0].data.providers[0];
    assert.equal(usage.usage.windows['5h'].remainingPercent, 84);
    assert.ok(!('accountLabel' in usage));
    assert.deepEqual(quota.results[4].data.stopped, ['cancel']);
    assert.deepEqual(quota.results[5].data.subscriptions.map(s => s.watchId).sort(), ['drop', 'reset']);
    await profileRequest(`/api/session/${quota.other}/prompt`, 200, { text: quota.unrelated });
    while (!quota.unrelatedStop && Date.now() < deadline) await delay(150);
    assert.deepEqual(quota.unrelatedStop?.data?.stopped, []);
    quota.changed = true;
  }
  const toolChannels = async () => (await readFile('/proc/net/unix', 'utf8')).split('\n')
    .filter(line => / @[\da-f]{64}$/.test(line));
  const waitTeam = async predicate => {
    for (let i = 0; i < 160; i++) {
      if (team.failure) assert.fail(team.failure);
      if (await predicate()) return;
      await delay(150);
    }
    assert.fail(JSON.stringify({ issued: team.issued, results: team.results, history: await teamHistory() }).slice(0, 4000));
  };
  const published = async () => (await teamHistory()).filter(message =>
    message.type === 'assistant' && message.content?.some(part => part.type === 'text' && part.text === team.reply));
  const checkPublications = async () => {
    const history = await teamHistory();
    const explicit = await published();
    assert.equal(explicit.length, 1);
    const [reply] = explicit;
    assert.match(reply.id, /_published_00000000$/);
    const path = `/api/session/${team.id}`;
    assert.deepEqual((await profileRequest(`${path}/message/${reply.id}`, 200)).data, reply);
    const finals = history.filter(message => message.content?.some(part => part.type === 'text' && part.text === team.final));
    assert.equal(finals.length, 1);
    const { leadPublished, leadReplies } = (await profileRequest(path, 200)).data.metadata.openchamber;
    assert.equal(leadPublished[reply.id], true);
    assert.equal(leadPublished[finals[0].id], true);
    assert.deepEqual(leadReplies[reply.id], { text: team.reply, at: reply.time.created });
    const ids = [reply.id, finals[0].id].map(digest);
    if (team.replyIds) assert.deepEqual(ids, team.replyIds);
    else team.replyIds = ids;
  };
  if (process.env.CHAT_TEAM) {
    const created = await profileRequest('/api/session', 200, { location: { directory: root }, title: 'Local delegation',
      model: { id: 'local', providerID: 'fixture' }, metadata: { openchamber: { lead: { at: Date.now() } } } });
    team.id = created.data.id;
    await profileRequest('/api/openchamber/agent-tool', 401, {
      sessionID: team.id, messageID: 'msg_unrelated', callID: 'call_unrelated', tool: 'openchamber',
      input: { action: 'lead.decisions' },
    });
    const unrelated = await profileRequest('/api/session', 200, { location: { directory: root },
      title: 'Unrelated caller', model: { id: 'local', providerID: 'fixture' } });
    team.unrelatedId = unrelated.data.id;
    await profileRequest(`/api/session/${team.unrelatedId}/prompt`, 200, { text: team.unrelated });
    await waitTeam(() => team.refusal);
    assert.match(team.refusal, /This session cannot perform this action/);
    const active = await toolChannels();
    assert.equal(active.length, 1);
    console.log('HTTP caller and unrelated session refused');
    assert.equal((await profileRequest('/api/config/reload', 200, {})).success, true);
    await waitTeam(async () => {
      const current = await toolChannels();
      return current.length === 1 && current[0].split('@').at(-1) !== active[0].split('@').at(-1);
    });
    console.log('Core reload closed the old private channel and bound a fresh one');
    await profileRequest(`/api/session/${team.id}/prompt`, 200, { text: team.prompt });
    await waitTeam(() => team.followed && team.results.some(result => result.includes('session.send')));
    const sent = (await profileRequest(`/api/session/${team.unrelatedId}/message`, 200)).data
      .filter(message => message.text === team.followup);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].metadata.openchamber.promptedBy.sessionID, team.id);
    console.log('session.send reached the target once with the executing lead as sender');
    if (scheduled) {
      await waitTeam(async () => (await teamHistory()).some(row => row.type === 'idle'));
      await profileRequest(`/api/session/${team.id}/prompt`, 200, { text: team.summary, metadata: { schedule: { id: 'check' } } });
    }
    await waitTeam(async () => Object.keys((await profileRequest(`/api/session/${team.id}`, 200)).data.metadata.openchamber.leadPublished ?? {}).length === 2);
    await checkPublications();
    assert.equal(team.notices, 1);
    assert.deepEqual(team.issued, ['lead.decisions', 'session.send', ...(scheduled ? [] : ['session.create', 'report.send']), 'lead.team',
      ...(checkBoard ? ['lead.board', 'lead.board', 'lead.board'] : []), 'lead.publish', 'lead.publish']);
    const publications = team.results.map(result => JSON.parse(result)).filter(reply => reply.action === 'lead.publish');
    assert.equal(publications.length, 2);
    assert.equal(publications[0].data.published, true);
    assert.equal(publications[1].data.pending, true);
    for (const action of new Set(team.issued)) {
      assert.ok(team.results.some(result => {
        const reply = JSON.parse(result);
        return reply.action === action && reply.ok === true;
      }), `No successful ${action} reply: ${JSON.stringify(team.results)}`);
    }
    if (!scheduled) {
      const results = team.results.map(result => JSON.parse(result));
      team.workerId = results.find(reply => reply.action === 'session.create').data.sessionId;
      const roster = results.find(reply => reply.action === 'lead.team').data;
      assert.ok(JSON.stringify(roster).includes(team.workerId) && JSON.stringify(roster).includes(team.summary));
    }
    await waitTeam(async () => (await teamHistory()).filter(row => row.type === 'idle').length >= 2);
    console.log(scheduled ? 'Scheduled wake: explicit and final replies reached history' : 'Lead delegated, worker reported, explicit and final replies reached history');
  }
  const phoneRequest = async (grant, path, body, expected = 200) => {
    const response = await fetch(base + path, { method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${grant.clientToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(body) });
    assert.equal(response.status, expected, `${path}: ${response.status}`);
    return response.json();
  };
  if (process.env.CHAT_PUSH) {
    for (const localOnly of [true, false, false]) {
      const { pairing } = await profileRequest('/api/client-auth/pairing/sessions', 201, {
        allowedClientKinds: ['mobile'], serverUrl: localOnly ? base : 'https://phone.invalid',
      });
      const redemption = await fetch(`${base}/api/client-auth/pairing/redeem`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pairingId: pairing.id, secret: pairing.secret, clientKind: 'mobile' }),
      });
      assert.equal(redemption.status, 200);
      const grant = await redemption.json();
      assert.equal(grant.serverId, serverEnv.OPENCHAMBER_LOCAL_SERVER_ID);
      const deviceToken = randomBytes(32).toString('hex');
      assert.equal((await phoneRequest(grant, '/api/push/delivery')).localOnly, localOnly);
      const registered = await phoneRequest(grant, '/api/push/apns-token', { token: deviceToken, platform: 'ios' });
      assert.equal(registered.ok, true);
      assert.equal(registered.localOnly === true, localOnly);
      if (!localOnly) phones.push({ ...grant, path: `/3/device/${deviceToken}` });
    }
  }
  const notes = [];
  for (const path of contextPaths) {
    const body = `Project note ${randomUUID()}`;
    const { note } = await profileRequest(`${path}/notes`, 201, { body });
    assert.equal(note.body, body);
    notes.push(note);
  }
  const checkProfile = async () => {
    for (const [i, path] of contextPaths.entries()) {
      const data = await profileRequest(path, 200);
      assert.deepEqual(data.notes.map(note => note.id), [notes[i].id]);
      assert.equal(data.notes[0].body, notes[i].body);
    }
    assert.equal((await profileRequest(settingsPath, 200)).fontSize, 117);
  };
  await profileRequest('/api/project-context/path_L3Vua25vd24/notes', 403, { body: 'Denied' });
  await profileRequest(settingsPath, 200, { fontSize: 117 }, 'PUT');
  await checkProfile();
  console.log('Settings and context: two separate projects, unknown project denied, saved font size');
  const visible = text => page.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 14000 });
  const restored = [];
  const checkOpened = async session => {
    await page.locator(`[data-session-row="${session}"][aria-current="page"]:visible`).first().waitFor();
    const deadline = Date.now() + 9000;
    let time;
    do {
      ({ time } = (await profileRequest(`/api/session/${session}`, 200)).data);
      if (time.idle && time.viewed >= time.idle) return;
      await delay(100);
    } while (Date.now() < deadline);
    assert.fail(`The open chat never recorded its finished turn as viewed: ${JSON.stringify(time)}`);
  };
  const checkNotice = (session, index) => {
    const rows = notices.filter(n => n.sessionId === session);
    assert.ok(rows.length <= 1, 'Repeated completion on the browser control stream');
    for (const notice of rows) {
      assert.equal(notice.title, project.label);
      assert.equal(notice.body, noticeText(cases[index].answer));
      assert.equal(notice.directory, root);
      assert.equal(notice.tag, `ready-${session}`);
      assert.equal(notice.requireHidden, false);
    }
    return rows.length;
  };
  let reconnectProof;
  for (const [index, test] of cases.entries()) {
    if (index) {
      await page.getByRole('button', { name: 'New session', exact: true }).first().click();
      await composer.waitFor();
      const choose = page.getByRole('button', { name: 'Choose project', exact: true }).first();
      if (await choose.isVisible()) {
        await choose.click();
        await page.getByText('Disposable project', { exact: true }).last().click();
      }
    }
    await visible('Local');
    await composer.fill(test.prompt);
    if (!index) {
      await page.locator('input[type=file]:not([capture])').first().setInputFiles(attachment);
      await visible(attachment.name);
    }
    if (process.env.CHAT_PUSH) {
      const hidden = page.waitForResponse(r => new URL(r.url()).pathname === '/api/push/visibility'
        && r.request().method() === 'POST' && !r.request().postDataJSON().visible && r.ok());
      await page.evaluate(() => {
        document.hasFocus = () => false;
        window.dispatchEvent(new PageTransitionEvent('pagehide'));
      });
      await hidden;
    }
    const sent = page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/session\/ses_[^/]+\/prompt$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Send message', exact: true }).first().click();
    const response = await sent;
    assert.equal(response.status(), 200);
    const session = new URL(response.url()).pathname.split('/')[3];
    const receipt = (await response.json()).data;
    if (!index) assert.equal(response.request().postDataJSON().files[0].uri, `data:text/plain;base64,${attachment.buffer.toString('base64')}`);
    assert.equal(receipt.sessionID, session);
    if (!index) {
      await visible(firstBlock);
      const current = frames.find(({ frame }) => frame.payload?.type === 'session.text.delta' &&
        frame.payload.data.sessionID === session)?.socket;
      assert.ok(current && !current.isClosed());
      await delay(Math.max(0, socketReadyAt() + 2100 - Date.now()));
      // Heap enumeration can take longer than the reconnect deadline under CPU pressure.
      const lookup = performance.now();
      const { result } = await control.send('Runtime.evaluate', { expression: 'WebSocket.prototype' });
      const { objects } = await control.send('Runtime.queryObjects', { prototypeObjectId: result.objectId });
      assert.ok(!current.isClosed() && !sockets.some(socket =>
        socket !== current && !socket.isClosed() && socket.url() === current.url()), 'Ambiguous or closed delta stream');
      const start = performance.now();
      const [closeMs, next] = await Promise.all([
        current.waitForEvent('close').then(() => Math.round(performance.now() - start)),
        page.waitForEvent('websocket', socket => new URL(socket.url()).pathname === '/api/global/event/ws'),
        control.send('Runtime.callFunctionOn', {
          objectId: objects.objectId,
          arguments: [{ value: current.url() }],
          functionDeclaration: `function (url) {
            const streams = this.filter(ws => ws.readyState === WebSocket.OPEN && ws.url === url);
            if (streams.length === 1) streams[0].close();
            return streams.length;
          }`,
        }).then(({ result }) => assert.equal(result.value, 1, 'Expected one open delta stream in Chrome')),
      ]);
      if (!frames.some(row => row.socket === next && row.frame.type === 'ready')) {
        await next.waitForEvent('framereceived', ({ payload }) => JSON.parse(payload).type === 'ready');
      }
      assert.ok(new URL(next.url()).searchParams.get('lastEventId'));
      console.log('Delta reconnect', { from: sockets.indexOf(current), to: sockets.indexOf(next),
        lookupMs: Math.round(start - lookup), closeMs, readyMs: Math.round(performance.now() - start) });
      resume.resolve();
    }
    const checkAnswer = async () => {
      for (const block of test.answer.split('\n\n')) {
        await visible(block);
        assert.equal(await page.getByText(block, { exact: true }).filter({ visible: true }).count(), 1);
      }
    };
    await checkAnswer();
    if (!process.env.CHAT_PUSH) await checkOpened(session);
    else {
      if (!notices.some(n => n.sessionId === session)) await once(completed, session, { signal: AbortSignal.timeout(9000) });
      assert.equal(checkNotice(session, index), 1, 'Missing completion on the browser control stream');
      const expected = phones.slice(index);
      const alerts = () => phoneAlerts.filter(d => d.data.sessionId === session);
      for (let n = 0; n < 100 && alerts().length < expected.length; n++) await delay(50);
      await phoneRequest(phones[1], '/api/push/vapid-public-key');
      if (alerts().length !== expected.length) {
        const doc = JSON.parse(await readFile(`${profile}/push.blood.json`));
        console.log('Push counts', Object.keys(doc.grants).length, Object.keys(doc.tokensBySession).length, doc.claims.length, phoneAlerts.length);
      }
      assert.equal(alerts().length, expected.length);
      for (const { data } of alerts()) assert.equal(data.serverId, serverEnv.OPENCHAMBER_LOCAL_SERVER_ID);
      for (const phone of expected) assert.ok(alerts().some(d => d.path === phone.path));
      if (!index) {
        await profileRequest(`/api/client-auth/clients/${phones[0].client.id}`, 200, undefined, 'DELETE');
        await phoneRequest(phones[0], '/api/push/delivery', undefined, 401);
      }
    }
    api.clear();
    const history = page.waitForResponse(r => new URL(r.url()).pathname === `/api/session/${session}/message`);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const messages = await (await history).json();
    assert.ok(JSON.stringify(messages).includes(receipt.id));
    if (!index) {
      const live = frames.filter(({ frame }) => frame.payload?.type === 'session.text.delta' &&
        frame.payload.data.sessionID === session);
      assert.equal(new Set(live.map(({ socket }) => socket)).size, 2);
      assert.equal(live.map(({ frame }) => frame.payload.data.delta).join(''), test.answer);
      const ids = new Set(live.map(({ frame }) => frame.payload.data.assistantMessageID));
      assert.equal(ids.size, 1);
      const [assistantId] = ids;
      assert.ok(JSON.stringify(messages).includes(assistantId));
      assert.ok(JSON.stringify(messages).includes(attachment.buffer.toString('base64')));
      reconnectProof = {
        sockets: new Set(live.map(({ socket }) => socket)).size, cursor: true,
        assistantIdHash: digest(assistantId), userIdHash: digest(receipt.id), answerHash: digest(test.answer),
        attachmentHash: digest(attachment.buffer), promptPosts: posts.length, restored: true,
        deliveries: calls.filter(c => !c.title && c.attached).length,
      };
    }
    assert.equal(JSON.stringify(messages).split(JSON.stringify(test.answer)).length, 2);
    await page.getByText(test.prompt).filter({ visible: true }).first().waitFor();
    if (!index) await visible(attachment.name);
    await checkAnswer();
    assert.ok(api.has(`GET /api/session/${session}/message 200`));
    assert.equal(await page.getByText(cases[1-index].answer.split('\n\n').at(-1), { exact: true }).filter({ visible: true }).count(), 0);
    restored.push(session);
  }
  assert.equal(new Set(restored).size, 2);
  if (process.env.CHAT_PUSH) {
    assert.equal(phoneAlerts.length, 3);
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await mobile.goto(`${base}/mobile.html`);
    const password = mobile.locator('input[type=password]').first();
    await password.fill(login);
    await password.press('Enter');
    await password.waitFor({ state: 'hidden', timeout: 8000 });
    for (const index of [1, 0]) {
      const { sessionId } = phoneAlerts.find(d => d.data.sessionId === restored[index] && d.path === phones[1].path).data;
      const history = mobile.waitForResponse(r => new URL(r.url()).pathname === `/api/session/${sessionId}/message` && r.ok(), { timeout: 12000 });
      await mobile.goto(`${base}/mobile.html?session=${encodeURIComponent(sessionId)}`);
      try {
        await history;
        await mobile.getByText(cases[index].answer.split('\n\n').at(-1), { exact: true }).first().waitFor({ timeout: 8000 });
      } catch (error) {
        console.log('Mobile:', (await mobile.locator('body').innerText()).slice(0, 400));
        throw error;
      }
    }
    console.log('Push: LAN local only, two APNs alerts then one after revoke, both sessions opened on hosted mobile', binary);
    return;
  }
  restored.forEach(checkNotice);
  assert.ok(notices.every(n => n.sessionId && [...restored, team.id, team.unrelatedId, team.workerId].includes(n.sessionId)), JSON.stringify(notices));
  assert.deepEqual(posts, restored);
  assert.ok(calls.some(c => !c.title && c.index === 0 && c.phase === 'initial' && c.attached));
  for (const index of [0, 1]) assert.equal(calls.filter(c => !c.title && c.index === index && c.model === 'local').length, 1);
  const switchSession = async (test, id) => {
    const row = id ? page.locator(`[data-session-row="${id}"] [data-session-row-main]:visible`).first()
      : page.getByText(test.title, { exact: true }).filter({ visible: true }).first();
    const more = page.locator('[data-sidebar-row-key$=":show"]')
      .locator('button:visible').filter({ hasText: /^Show more/ }).first();
    await row.or(more).first().waitFor();
    if (!await row.isVisible()) {
      await more.click();
      console.log('Show more:', test.title);
    }
    await row.scrollIntoViewIfNeeded();
    const bounds = await row.boundingBox();
    assert.ok(bounds);
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    if (id) await page.locator(`[data-session-row="${id}"][aria-current="page"]:visible`).first().waitFor();
    await visible(test.answer.split('\n\n').at(-1));
  };
  const checkLeadChat = async () => {
    await switchSession({ title: 'Local delegation', answer: team.reply }, team.id);
    await visible(team.final);
    const counts = await Promise.all([team.reply, team.final].map(text =>
      page.getByText(text, { exact: true }).filter({ visible: true }).count()));
    assert.deepEqual(counts, [1, 1]);
    team.visibleReplies.push(counts);
    if (checkBoard) {
      for (const action of ['lead.boardView', 'lead.readReview']) {
        await profileRequest('/api/openchamber/control', 403, { action, input: { sessionId: team.unrelatedId } });
      }
      const digest = page.locator('[data-lead-digest]:visible').first();
      if (await digest.getAttribute('aria-expanded') !== 'true') {
        const reads = ['lead.boardView', 'lead.overview'].map(action => page.waitForResponse(response =>
          new URL(response.url()).pathname === '/api/openchamber/control' && response.request().postDataJSON()?.action === action));
        await digest.click();
        const [board, overview] = await Promise.all(reads);
        assert.equal(board.status(), 200, await board.text());
        assert.equal(overview.status(), 200, await overview.text());
        const view = await board.json();
        assert.equal(view.sessionId, team.id);
        assert.ok(view.sections.finished.items.some(row => row.id === team.workerId && row.state === 'landed'), JSON.stringify(view));
        assert.deepEqual((await overview.json()).evidence, []);
      }
      const finished = page.locator('[data-lead-board="finished"]:visible').first();
      const unfold = async toggle => { if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click(); };
      await unfold(finished.locator('h3 button'));
      await finished.getByRole('button', { name: 'Show 1 agent', exact: true }).click();
      await page.locator(`[data-board-row="${team.workerId}"]:visible`).first().waitFor();
      const review = page.locator('[data-lead-review]:visible, [data-lead-nav="review"]:visible').first();
      if (team.visibleReplies.length === 1) assert.equal(await review.count(), 0);
      else {
        await page.locator(`[data-lead-pool="${team.pool}"]:visible`).first().click();
        await page.locator('[data-pool-task="verify"]:visible').first().click();
        await visible(team.second);
        await page.getByText('Attempt 1', { exact: true }).filter({ visible: true }).first().click();
        await visible(team.first);
        while (!await review.isVisible()) await page.locator('[data-squad-back]:visible').first().click();
        await review.click();
        await visible(team.review);
        await visible(team.source);
        console.log('Squad task opened both saved attempts');
      }
      console.log('Lead board opened the owned result and strategic review; unrelated session denied');
      await page.getByRole('button', { name: 'Close panel', exact: true }).filter({ visible: true }).first().click();
      await page.locator('[data-lead-digest][aria-expanded="false"]:visible').first().waitFor();
    }
    console.log('Chat shows both lead replies exactly once');
  };
  if (process.env.CHAT_TEAM) await checkLeadChat();
  await switchSession(cases[0]);
  const button = name => page.getByRole('button', { name, exact: true }).first();
  if (process.env.CHAT_OUTAGE) {
    const session = restored[0];
    const sentBefore = posts.length;
    const start = frames.length;
    await page.evaluate(dirs => {
      window.folderStreams = dirs.map(directory => {
        const url = new URL('/api/event/ws', location.href);
        url.protocol = 'ws:';
        url.searchParams.set('directory', directory);
        const socket = new WebSocket(url);
        const events = [];
        socket.onmessage = e => events.push(JSON.parse(e.data));
        return { socket, events };
      });
    }, [root, sibling]);
    const ready = count => page.waitForFunction(n => window.folderStreams.every(stream =>
      stream.events.filter(e => e.type === 'ready' && e.scope === 'directory').length >= n), count, { timeout: 16000 });
    await ready(1);
    await composer.fill(stopPrompt);
    await button('Send message').click();
    await visible(unfinished);
    await button('Stop generating').waitFor();
    const tasks = `/proc/${listenerPid}/task`;
    const children = readdirSync(tasks).flatMap(tid => {
      try { return readFileSync(`${tasks}/${tid}/children`, 'utf8').trim().split(/\s+/).filter(Boolean); }
      catch { return []; }
    });
    const core = children.filter(pid => {
      try { return readlinkSync(`/proc/${pid}/cwd`) === `${profile}/opencode`; }
      catch { return false; }
    });
    assert.equal(core.length, 1);
    process.kill(Number(core[0]), 'SIGKILL');
    await ready(2);
    await button('Stop generating').waitFor({ state: 'hidden' });
    await composer.fill(continued);
    await button('Send message').click();
    await visible(nextReply);
    await button('Stop generating').waitFor({ state: 'hidden' });
    await page.waitForFunction(id => window.folderStreams[0].events.some(e =>
      e.payload?.type === 'session.execution.succeeded' && JSON.stringify(e).includes(id)), session);
    await page.waitForFunction(() => window.folderStreams.every(stream =>
      stream.events.some(e => e.payload?.type === 'openchamber:heartbeat')), undefined, { timeout: 32000 });
    const [active, other] = await page.evaluate(() => window.folderStreams.map(stream => stream.events));
    const relevant = events => events.filter(e => e.payload?.type.startsWith('session.') && JSON.stringify(e).includes(session));
    const ids = events => relevant(events).map(e => e.eventId);
    const observed = ids(active);
    assert.deepEqual(ids(other), []);
    assert.ok(active.filter(e => e.eventId).every(e => e.directory === root));
    assert.deepEqual(observed, ids(frames.slice(start).map(row => row.frame)));
    assert.equal(new Set(observed).size, observed.length);
    assert.equal(relevant(active).filter(e => e.payload.type === 'session.text.delta').map(e => e.payload.data.delta).join(''),
      `${unfinished}\n\n${nextReply}`);
    assert.deepEqual(posts.slice(sentBefore), [session, session]);
    assert.equal(await page.getByText(nextReply, { exact: true }).filter({ visible: true }).count(), 1);
    console.log(`Core outage: ${observed.length} matching session events, no duplicates or sibling leaks, continued in place`);
    return;
  }
  return { teamHistory, startQuota, toolChannels, waitTeam, published, checkPublications, checkProfile,
    visible, restored, reconnectProof, switchSession, checkLeadChat, button };
}
