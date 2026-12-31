import './profile-guard.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { api, calls, chromium, cleanup, commandMarker, coordinatorWaiting, env, fileName, fileText,
  launch, login, profile, release, render, resume, root, sibling, team, token, tree } from './chat/fixtures.mjs';

import { startProviders } from './chat/providers.mjs';
import { exerciseSessions } from './chat/sessions.mjs';
import { exerciseActions } from './chat/actions.mjs';
import { verifyRestart } from './chat/restart.mjs';

let page;
chat: try {
  const privatePages = process.env.CHAT_RENDER === 'pin'
    ? await (await import('./pin-pages.mjs')).pinRelay(process.argv[3], cleanup) : null;
  const project = { id: `path_${Buffer.from(root).toString('base64url')}`, path: root, label: 'Disposable project',
    defaultModel: 'fixture/local', addedAt: Date.now() };
  const secondProject = { ...project, id: `path_${Buffer.from(sibling).toString('base64url')}`, path: sibling, label: 'Second project' };
  const { phoneAlerts, phones, model, checkProvider } = await startProviders({
    privatePages, secondProject,
  });
  await writeFile(`${profile}/settings.json`, JSON.stringify({
    agentUsageToolEnabled: Boolean(process.env.CHAT_QUOTA),
    agentWorkflowToolEnabled: false,
    favoriteModels: process.env.CHAT_ACTIONS ? [{ providerID: 'fixture', modelID: 'alternate' }] : undefined,
    projects: [project, secondProject],
    activeProjectId: project.id, lastDirectory: root, followUpBehavior: 'queue', mcpSwitchRuntimeOnly: true,
    nativeNotificationsEnabled: true, notifyOnCompletion: true, notificationMode: 'always', sessionGoalEnabled: true,
    notificationTemplates: { completion: { title: '{project_name}', message: '{last_message}' } },
  }));
  await mkdir(`${root}/.opencode/commands`, { recursive: true });
  if (process.env.CHAT_SKILLS) {
    for (const [directory, name, extra] of [
      [root, 'proof-alpha', 'description: Alpha'],
      [root, 'proof-manual', 'description: Manual\ndisable-model-invocation: true'],
      [root, 'proof-disk', 'description: [invalid, list]'],
      [sibling, 'proof-beta', 'description: Beta'],
      [sibling, 'proof-gamma', 'description: Gamma'],
    ]) {
      const folder = `${directory}/.opencode/skills/${name}`;
      await mkdir(folder, { recursive: true });
      await writeFile(`${folder}/SKILL.md`, `---\nname: ${name}\n${extra}\n---\nFixture\n`);
    }
  }
  await writeFile(`${root}/.opencode/commands/catalog-check.md`, `---\ndescription: Check command catalog\n---\n${commandMarker}`);
  await writeFile(`${root}/opencode.json`, JSON.stringify({
    agents: process.env.CHAT_RENDER ? { quiet: { description: 'No pages', permissions: [
      { action: 'openchamber_*', resource: '*', effect: 'deny' },
    ] } } : undefined,
    mcp: { servers: { catalog: { type: 'remote', url: `http://127.0.0.1:${model.address().port}/mcp` } } },
    experimental: { todo: true }, model: 'fixture/local', providers: { fixture: {
      name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'fixture' },
      models: { local: { modelID: 'local', name: 'Local' }, alternate: { modelID: 'alternate', name: 'Alternate' } },
    } },
  }));
  await writeFile(`${sibling}/opencode.json`, await readFile(`${root}/opencode.json`));
  if (process.env.CHAT_ACTIONS) {
    await writeFile(`${root}/${fileName}`, fileText);
    await writeFile(`${sibling}/${fileName}`, 'Wrong project');
    for (const args of [['init', '-q'], ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
      'commit', '-qm', 'Fixture', '--allow-empty'], ['worktree', 'add', '-q', '--detach', tree]]) {
      const git = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      assert.equal(git.status, 0, git.stderr);
    }
  }
  const serverEnv = {
    ...privatePages?.env,
    OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST, OPENCHAMBER_LOCAL_UI_PASSWORD: login, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_OPENCODE_BINARY: process.env.OCPROCESS_TEST_BINARY,
  };
  if (process.env.CHAT_PUSH) {
    Object.assign(serverEnv, {
      OPENCHAMBER_LOCAL_SERVER_ID: randomUUID(),
      OPENCHAMBER_PUSH_RELAY_DISABLED: 'true', OPENCHAMBER_APNS_TEAM_ID: 'team',
      OPENCHAMBER_APNS_KEY_ID: 'kid', OPENCHAMBER_APNS_P8_PATH: `${process.env.CHAT_PUSH}/fixture.key`,
    });
  }
  const grant = spawnSync('script', ['-qec', '"$SERVER" project allow "$SIBLING"', '/dev/null'],
    { input: 'yes\n', env: { ...env, ...serverEnv, SERVER: process.argv[2], SIBLING: sibling }, encoding: 'utf8' });
  assert.equal(grant.status, 0, grant.stdout);
  const base = await launch(process.argv[2], [], serverEnv);
  const stopServer = cleanup.at(-1);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  cleanup.push(() => browser.close());
  const browserContext = await browser.newContext({ locale: 'en-US' });
  page = await browserContext.newPage();
  const skillReplies = new Map();
  let browserSkillDenied = false;
  const heldSkills = Promise.withResolvers();
  const releaseSkills = Promise.withResolvers();
  if (process.env.CHAT_SKILLS) {
    let failed = false;
    await page.route('**/api/config/skills?*', async route => {
      const directory = new URL(route.request().url()).searchParams.get('directory');
      if (directory === sibling) {
        if (!failed) {
          failed = true;
          return route.abort('failed');
        }
        heldSkills.resolve();
        await releaseSkills.promise;
      }
      await route.continue();
    });
    page.on('response', async response => {
      const { pathname, searchParams } = new URL(response.url());
      const directory = searchParams.get('directory');
      if (pathname === '/api/agent' && response.ok()) {
        const agents = await response.json();
        browserSkillDenied ||= agents.data?.find(a => a.id === 'build')?.permissions?.some(
          rule => rule.action === 'skill' && rule.resource === 'browser' && rule.effect === 'deny');
      }
      if (pathname !== '/api/config/skills' || !directory) return;
      const list = await response.json();
      console.log('Skills', directory, response.status(), list.modelSkillIds, list.skills?.map(s => s.name), list.error);
      skillReplies.set(directory, list);
    });
  }
  const catalogs = new Map();
  page.on('response', r => {
    const { pathname: path, searchParams } = new URL(r.url());
    if (r.ok() && /^\/api\/(command|mcp|integration)$/.test(path)) {
      const directory = searchParams.get('directory') || r.request().headers()['x-opencode-directory'];
      if (directory && decodeURIComponent(directory) !== root) return;
      if (!directory && catalogs.get(path)?.directory) return;
      catalogs.set(path, { directory, data: r.json().then(result => result.data).catch(() => null) });
    }
  });
  const reads = [];
  page.on('response', res => {
    if (new URL(res.url()).pathname.startsWith('/api/session-todos/')) {
      reads.push(res.status());
      if (!res.ok()) console.log('Task read failed', res.status(), res.url());
    }
  });
  const posts = [];
  const sockets = [];
  const frames = [];
  let readyAt = 0;
  page.on('websocket', socket => {
    const url = new URL(socket.url());
    if (url.pathname === '/api/global/event/ws') {
      sockets.push(socket);
      socket.on('framereceived', ({ payload }) => {
        const frame = JSON.parse(payload);
        if (frame.type === 'ready') readyAt = Date.now();
        frames.push({ socket, frame });
      });
      console.log('Global stream', url.pathname, [...url.searchParams.keys()]);
    }
  });
  const notices = [];
  const completed = new EventEmitter();
  const control = await page.context().newCDPSession(page);
  await control.send('Network.enable');
  const streams = new Set();
  const contextChanges = new Set();
  const taskChanges = [];
  const fileEvents = [];
  control.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (new URL(request.url).pathname === '/api/openchamber/events') streams.add(requestId);
  });
  control.on('Network.eventSourceMessageReceived', ({ requestId, data }) => {
    if (!streams.has(requestId)) return;
    const frame = JSON.parse(data);
    if (frame.type === 'openchamber:project-context-changed') contextChanges.add(frame.properties.projectId);
    if (frame.type === 'openchamber:session-todos') taskChanges.push(frame.properties);
    if (frame.type === 'openchamber:file-open-request') fileEvents.push(frame.properties);
    if (frame.type !== 'openchamber:notification' || frame.properties.kind !== 'ready') return;
    notices.push(frame.properties);
    completed.emit(frame.properties.sessionId);
  });
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && path.endsWith('/prompt') && ![team.id, team.unrelatedId].includes(path.split('/')[3])) posts.push(path.split('/')[3]);
  });
  page.setDefaultTimeout(9000);
  const savedFields = new Set();
  const failedSettings = [];
  page.on('response', res => {
    const url = new URL(res.url());
    if (url.pathname === '/api/config/settings' && res.request().method() === 'PUT') {
      const keys = Object.keys(res.request().postDataJSON());
      if (res.ok()) keys.forEach(key => savedFields.add(key));
      else if (res.status() !== 401) failedSettings.push([res.status(), keys]);
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
      api.add(`${res.request().method()} ${url.pathname} ${res.status()}`);
    }
  });
  page.on('pageerror', err => console.log('Page error', err.name, err.message.slice(0, 100)));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type=password]').first().fill(login);
  await page.locator('input[type=password]').first().press('Enter');
  const composer = page.locator('#root [contenteditable=true]:visible, #root textarea:visible').first();
  await composer.waitFor();
  await page.getByRole('button', { name: 'Choose project', exact: true }).first().click();
  await page.getByText('Disposable project', { exact: true }).last().click();
  const contextPaths = [root, sibling].map(path => `/api/project-context/path_${Buffer.from(path).toString('base64url')}`);
  const settingsPath = '/api/config/settings?surface=web';
  const profileRequest = (path, status, body, method = body ? 'POST' : 'GET') =>
    page.evaluate(async ({ path, status, method, body }) => {
      const response = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (response.status !== status) throw new Error(`${method} ${path}: expected ${status}, received ${response.status}: ${await response.text()}`);
      if (response.ok && response.status !== 204) return response.json();
    }, { path, status, body, method });
  if (process.env.CHAT_WORKFLOW) {
    await profileRequest(settingsPath, 400, { agentWorkflowAutoApprove: 'always' }, 'PUT');
    assert.deepEqual(failedSettings.pop(), [400, ['agentWorkflowAutoApprove']]);
    await profileRequest(settingsPath, 200, { agentWorkflowToolEnabled: true }, 'PUT');
    assert.equal((await profileRequest(settingsPath, 200)).agentWorkflowToolEnabled, true);
  }
  if (process.env.CHAT_SKILLS) {
    page.setDefaultTimeout(10000);
    const choose = async label => {
      await page.locator('[data-fit-label="project"]:visible').first().click();
      await page.getByText(label, { exact: true }).last().click();
    };
    const picker = async (names, excluded) => {
      await composer.fill('$proof');
      for (const name of names) await page.getByText(name, { exact: true }).first().waitFor();
      for (const name of excluded) assert.equal(await page.getByText(name, { exact: true }).count(), 0);
      await composer.press('Escape');
      await composer.fill('');
    };
    const count = async directory => {
      const n = skillReplies.get(directory).modelSkillIds.filter(id => id !== 'browser').length;
      await page.locator('[data-work-status-section="context-sources"]:visible')
        .getByText(new RegExp(`\\b${n} skills?\\b`)).first().waitFor();
      assert.ok(browserSkillDenied);
      console.log('Context', directory, n, 'skills after Build denies browser');
    };
    const alpha = ['proof-alpha', 'proof-manual', 'proof-disk'];
    const beta = ['proof-beta', 'proof-gamma'];
    await picker(alpha, beta);
    assert.deepEqual(skillReplies.get(root).modelSkillIds.filter(id => id.startsWith('proof-')), ['proof-alpha']);
    await count(root);
    await choose(secondProject.label);
    await Promise.race([heldSkills.promise, delay(12000, null, { ref: false }).then(() => assert.fail('No second project skills'))]);
    await choose(project.label);
    const late = page.waitForResponse(response => {
      const { pathname, searchParams } = new URL(response.url());
      return pathname === '/api/config/skills' && searchParams.get('directory') === sibling;
    });
    releaseSkills.resolve();
    assert.equal((await late).status(), 200);
    await picker(alpha, beta);
    await count(root);
    await choose(secondProject.label);
    await picker(beta, alpha);
    assert.deepEqual(skillReplies.get(sibling).modelSkillIds.filter(id => id.startsWith('proof-')).sort(), beta);
    await count(sibling);
    await choose(project.label);
    await picker(alpha, beta);
    await count(root);
    await composer.fill('$proof');
    await page.getByText('proof-manual', { exact: true }).first().click();
    assert.match(await composer.innerText(), /proof-manual/);
    console.log('Skills: B failed and retried after A/B/A, picker and Work status counts in both projects');
    break chat;
  }
  if (process.env.CHAT_RENDER) {
    await page.getByText('Local', { exact: true }).filter({ visible:true }).first().waitFor();
    if (privatePages) {
      const session = (await profileRequest('/api/session', 200, { location: { directory: root }, title: 'Private page',
        agent: 'build', model: { id: 'local', providerID: 'fixture' } })).data.id;
      await profileRequest(`/api/session/${session}/prompt`, 200, { text: render.prompt });
      for (let i = 0; i < 120 && !render.results.length; i++) await delay(150);
      await privatePages.check(launch, profileRequest, session, render);
      break chat;
    }
    await composer.fill(render.prompt);
    const sent = page.waitForResponse(r => r.request().method() === 'POST' && /\/prompt$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Send message', exact: true }).first().click();
    const session = new URL((await sent).url()).pathname.split('/')[3];
    const other = (await profileRequest('/api/session', 200, { location: { directory: root }, title: 'Denied',
      agent:'quiet', model: { id:'local', providerID:'fixture' } })).data.id;
    const sync = async id => assert.equal((await profileRequest('/api/session-knowledge/sync', 200,
      { sessionId:id, directory:root })).synced,true);
    const frame = async text => {
      for (let i = 0; i < 120; i++) {
        for (const f of page.frames().slice(1)) {
          const target = f.getByText(text, { exact:true }).first();
          if (await target.isVisible()) return target;
        }
        await delay(150);
      }
      assert.fail(`Missing ${text}`);
    };
    await frame('Visible page');
    const live = await frame('Choose Live');
    const submit = async button => {
      const response = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/render/answer'));
      await button.click();
      assert.equal((await response).status(),200);
    };
    await submit(live);
    await page.getByText('Displayed pages', { exact:true }).first().waitFor();
    assert.equal(render.results.length,3);
    assert.match(JSON.stringify(render.results[1]),/Selected Live/);
    assert.deepEqual(render.checks[0],{probe:false,offered:true,guidance:true});
    const list = async id => (await profileRequest(`/api/openchamber/render/later?sessionId=${id}`,200)).pages;
    assert.equal((await list(other)).length,0);
    const [open] = await list(session);
    assert.equal(open.status,'open');
    await profileRequest('/api/openchamber/render/answer',404,{sessionId:other,callId:open.callID,summary:'Wrong session'});
    await page.getByText('Waiting for your answer on the page', {exact:true}).first().waitFor();
    await submit(await frame('Choose Later'));
    const messages = async id => (await profileRequest(`/api/session/${id}/message`,200)).data;
    const delivered = async id => (await messages(id)).filter(row => row.metadata?.source === 'openchamber-page-answer');
    const answers = await delivered(session);
    assert.equal(answers.length,1);
    assert.equal(answers[0].metadata.callId,open.callID);
    assert.match(answers[0].text,/Selected Later/);
    assert.equal((await delivered(other)).length,0);
    const probe = async (id, allowed, agent, guidance = allowed) => {
      for (let i = 0; i < 80 && (await profileRequest('/api/session/active',200)).data[id]; i++) await delay(150);
      if (agent) {
        const status = await page.evaluate(async ({id,root,agent}) => (await fetch(`/api/session/${id}/agent`, {
          method:'POST',headers:{'content-type':'application/json','x-opencode-directory':encodeURIComponent(root)},
          body:JSON.stringify({agent}),
        })).status,{id,root,agent});
        assert.ok(status >= 200 && status < 300,`Agent switch: ${status}`);
      } else await sync(id);
      const n = render.checks.length;
      await profileRequest(`/api/session/${id}/prompt`,200,{text:`${render.deny} ${randomUUID()}`});
      for (let i = 0; i < 80 && !render.checks.slice(n).some(c => c.probe); i++) await delay(150);
      assert.deepEqual(render.checks.slice(n).find(c => c.probe),{probe:true,offered:allowed,guidance});
    };
    await probe(other,false);
    await probe(session,false,'quiet');
    await probe(session,true,'build');
    await probe(other,false);
    await profileRequest(settingsPath,200,{agentRenderToolEnabled:false},'PUT');
    await probe(session,true,undefined,false);
    for (let i = 0; i < 80 && render.results.length < 4; i++) await delay(150);
    assert.equal(JSON.parse(render.results[3]).ok,false);
    assert.equal((await list(session)).length,1);
    await profileRequest(settingsPath,200,{agentRenderToolEnabled:true},'PUT');
    await probe(session,true);
    for (let i = 0; i < 80 && (await profileRequest('/api/session/active',200)).data[session]; i++) await delay(150);
    await profileRequest(`/api/session/${session}/prompt`,200,{text:render.delegate});
    for (let i = 0; i < 100 && (!render.workerId || render.workerResults.length < 3); i++) await delay(150);
    assert.ok(render.workerId);
    assert.equal(render.workerResults.length,3);
    assert.equal(render.workerResults[0].data.shown,true);
    for (const result of render.workerResults.slice(1)) {
      assert.equal(result.ok,false);
      assert.match(result.error.message,/without awaitAnswer or answerLater/);
    }
    assert.deepEqual(await list(render.workerId),[]);
    for (const callId of render.workerCalls.slice(1)) {
      await profileRequest('/api/openchamber/render/answer',404,{sessionId:render.workerId,callId,summary:'No pending answer'});
    }
    console.log('ownWork showed a page, refused both answer modes and registered no waits');
    console.log('Pages shown, live answer returned, deferred answer delivered to its session, denied agent omitted');
    break chat;
  }
  const socketReadyAt = () => readyAt;
  const client = {
    profileRequest, base, serverEnv, phones, contextPaths, settingsPath, page, composer, sockets,
    socketReadyAt, control, frames, notices, completed, project, phoneAlerts, posts, browser,
    catalogs, contextChanges, checkProvider, taskChanges, browserContext, fileEvents,
    stopServer, failedSettings, savedFields, reads,
  };
  const sessions = await exerciseSessions(client);
  if (!sessions) break chat;
  const progress = await exerciseActions(client, sessions);
  await verifyRestart(client, sessions, progress);
} catch (error) {
  console.log('Provider:', calls, 'HTTP:', [...api].slice(-60));
  if (page && process.env.CHAT_RENDER !== 'pin') console.log((await page.locator('body').innerText()).slice(0, 900));
  throw error;
} finally {
  coordinatorWaiting.resolve();
  resume.resolve();
  release();
  for (const stop of cleanup.reverse()) await stop();
  await rm(root, { recursive: true, force: true });
  await rm(sibling, { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
