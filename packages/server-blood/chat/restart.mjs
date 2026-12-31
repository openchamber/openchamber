import { setTimeout as delay } from 'node:timers/promises';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { readFileSync, watch } from 'node:fs';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { actions, binary, branchCalls, branches, calls, cases, checkBoard, cleanup, commandReply,
  continued, digest, edited, editedReply, fileName, flow, launch, localEdit, managed,
  nextReply, note, noticeText, plans, profile, quota, quotaSteps, root, scheduled, sibling,
  squad, stopPrompt, team, tree, unfinished, wake, wakeSteps } from './fixtures.mjs';

export async function verifyRestart(client, sessions, progress) {
  const {
    profileRequest, serverEnv, settingsPath, page, composer, notices, posts, browser,
    checkProvider, fileEvents, failedSettings, savedFields, reads,
  } = client;
  const {
    teamHistory, waitTeam, published, checkPublications, checkProfile, visible, restored,
    reconnectProof, switchSession, checkLeadChat, button,
  } = sessions;
  const {
    queue, checkMcp, rewind, bubble, native, source, sessionData, attempts, copy, checkFork,
    choose, partial, matrix, observed, refused, signIn, runActions, folders, taskPanel,
    selected, wakeHistory, scheduledPrompts, squadAlerts, squadPrompt, waitUntil,
  } = progress;
  const retryWake = process.env.CHAT_WAIT === 'retry';
  const journalFile = `${profile}/local-timer-journal-v1.json`;
  const readJournal = async () => JSON.parse(await readFile(journalFile, 'utf8'));
  const timerIds = new Set();
  if (retryWake) {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(`${profile}/opencode/data/opencode/opencode.db`);
    try {
      db.exec(`CREATE TRIGGER conflict_wake BEFORE INSERT ON session_inbox
        WHEN instr(new.payload, 'Timer after restart')
        BEGIN SELECT raise(IGNORE); END;
        CREATE TRIGGER reject_wake BEFORE INSERT ON session_inbox
        WHEN instr(new.payload, 'Script after restart')
        BEGIN SELECT raise(ABORT, 'fixture rejected wake'); END;
        CREATE TRIGGER reject_direct_wake BEFORE INSERT ON session_message
        WHEN new.type = 'synthetic' AND (instr(new.data, 'Script after restart') OR instr(new.data, 'Timer after restart'))
        BEGIN SELECT raise(ABORT, 'fixture rejected wake'); END`);
    } finally { db.close(); }
    const observer = watch(profile, (_, file) => {
      if (file !== 'local-timer-journal-v1.json') return;
      const timer = JSON.parse(readFileSync(journalFile, 'utf8')).entries.find(w => w.id === wake.timer);
      if (timer?.message) timerIds.add(timer.message);
    });
    cleanup.unshift(() => observer.close());
  }
  let restarted = await launch(process.argv[2], [], serverEnv);
  const saved = await fetch(`${restarted}${settingsPath}`, { headers: native });
  assert.equal(saved.status, 200);
  const restoredSettings = await saved.json();
  assert.equal(restoredSettings.lastDirectory, sibling);
  assert.equal(restoredSettings.homeDirectory, selected.homeDirectory);
  assert.equal(restoredSettings.activeProjectId, selected.activeProjectId);
  if (process.env.CHAT_QUOTA) {
    const deadline = Date.now() + 95000;
    for (;;) {
      const response = await fetch(`${restarted}/api/session/${quota.owner}/message`, { headers: native });
      assert.equal(response.status, 200);
      const rows = (await response.json()).data.filter(row => row.type === 'synthetic');
      if (rows.length >= 2) break;
      assert.ok(Date.now() < deadline, JSON.stringify({ rows, reads: quota.reads }));
      await delay(1000);
    }
    console.log('Offline: quota threshold and reset reached Core before browser login');
  }
  if (process.env.CHAT_WAIT) {
    const history = async id => {
      const response = await fetch(`${restarted}/api/session/${id}/message`, { headers: native });
      assert.equal(response.status, 200);
      return (await response.json()).data;
    };
    const deadline = Date.now() + 155000;
    for (;;) {
      const owner = await history(wake.id);
      const target = await history(wake.target);
      const delivery = owner.filter(row => row.type === 'synthetic');
      const prompts = target.filter(row => row.type === 'user' && row.text.includes(wake.run));
      if (retryWake && !wake.reserved && prompts.length === 2) {
        const reserved = (await readJournal()).entries.filter(w => [wake.timer, wake.script].includes(w.id) && w.message);
        if (reserved.length === 2 && timerIds.size >= 2) {
          const setControl = async enabled => {
            const response = await fetch(`${restarted}${settingsPath}`, {
              method: 'PUT', headers: { ...native, 'content-type': 'application/json' },
              body: JSON.stringify({ agentControlToolEnabled: enabled }),
            });
            assert.equal(response.status, 200);
            assert.equal((await response.json()).agentControlToolEnabled, enabled);
          };
          await setControl(false);
          await cleanup.at(-1)();
          assert.equal(timerIds.size, 2);
          assert.equal(reserved.find(w => w.id === wake.timer).message, [...timerIds][1]);
          console.log('Timer conflict: one durable ID replacement', [...timerIds]);
          const { DatabaseSync } = await import('node:sqlite');
          const db = new DatabaseSync(`${profile}/opencode/data/opencode/opencode.db`);
          try {
            for (const w of reserved) {
              assert.equal(db.prepare('select id from session_inbox where id = ?').get(w.message), undefined);
              assert.equal(db.prepare('select id from session_message where id = ?').get(w.message), undefined);
            }
            db.exec('DROP TRIGGER conflict_wake; DROP TRIGGER reject_wake; DROP TRIGGER reject_direct_wake');
          } finally { db.close(); }
          wake.reserved = reserved;
          console.log('Core admission blocked, restarting with reservations', reserved.map(w => w.message));
          restarted = await launch(process.argv[2], [], serverEnv);
          const revoked = await fetch(`${restarted}${settingsPath}`, { headers: native });
          assert.equal((await revoked.json()).agentControlToolEnabled, false);
          const ids = reserved.map(w => w.message);
          const inbox = async () => {
            const response = await fetch(`${restarted}/api/session/${wake.id}/inbox`, { headers: native });
            assert.equal(response.status, 200);
            return (await response.json()).data;
          };
          for (let pass = 0; pass < 5; pass++) {
            await delay(1000);
            for (const rows of [await inbox(), await history(wake.id)]) {
              assert.deepEqual(rows.filter(row => ids.includes(row.id)), []);
            }
          }
          await cleanup.at(-1)();
          console.log('Control revoked across restart: neither reservation entered Core');
          const mount = spawnSync('mount', ['--bind', journalFile, journalFile], { encoding: 'utf8' });
          assert.equal(mount.status, 0, mount.stderr);
          try {
            restarted = await launch(process.argv[2], [], serverEnv);
            await setControl(true);
            await waitUntil(async () => (await history(wake.id)).some(row => ids.includes(row.id)));
            await cleanup.at(-1)();
            const journal = await readJournal();
            for (const w of reserved) assert.deepEqual(journal.entries.find(entry => entry.id === w.id), w);
          } finally {
            const unmount = spawnSync('umount', [journalFile], { encoding: 'utf8' });
            assert.equal(unmount.status, 0, unmount.stderr);
          }
          restarted = await launch(process.argv[2], [], serverEnv);
          continue;
        }
      }
      if (delivery.length >= 4 && prompts.length >= 2) break;
      assert.ok(Date.now() < deadline, JSON.stringify({ delivery, prompts }));
      await delay(1000);
    }
    if (retryWake) {
      await waitUntil(async () => !(await readJournal()).entries.some(entry => [wake.timer, wake.script].includes(entry.id)));
      const messages = await history(wake.id);
      for (const w of wake.reserved) {
        const matches = messages.filter(message => message.metadata?.waitId === w.id);
        assert.deepEqual(matches.map(row => row.id), [w.message]);
        const [row] = matches;
        assert.equal(row.text, JSON.parse(w.body).text);
        assert.deepEqual(row.metadata, JSON.parse(w.body).metadata);
      }
      console.log('Recovered exact timer and script IDs once after a failed receipt write');
    }
    console.log('Offline: script, timer, alarm, watch batch and clock run reached Core before browser login');
  }
  await page.goto(restarted, { waitUntil: 'domcontentloaded' });
  await signIn();
  if (process.env.CHAT_WORKFLOW) {
    assert.ok(flow.results.some(result => result.action === 'workflow.result' && !result.ok));
    await switchSession(plans[0], flow.owner);
    const input = page.locator('[data-waiting-page] input:visible').first();
    await input.fill('Sample one');
    await input.press('Enter');
    await visible(flow.answer);
    await waitUntil(() => flow.results.some(result => result.action === 'workflow.result' && result.ok));
    const { runs } = await profileRequest(`/api/openchamber/workflows?sessionId=${flow.owner}`, 200);
    flow.latest = runs.find(row => row.id === flow.id);
    assert.equal(flow.latest?.state, 'completed');
    assert.equal(flow.latest.agents.length, 1);
    assert.equal(flow.latest.agents[0].state, 'completed');
    const usage = flow.latest.agents[0].usage;
    assert.ok(usage?.input > 0 && usage.input % 31 === 0 && usage.output === usage.input / 31 * 7, JSON.stringify(usage));
    console.log('Workflow worker usage from Core:', usage);
    if (process.env.CHAT_WAIT) {
      const reports = async () => (await wakeHistory(wake.target)).filter(row => row.type === 'synthetic' && row.metadata?.source === 'openchamber-workflow');
      await waitUntil(async () => (await reports()).length === 1);
      assert.equal((await reports())[0].metadata.runId, flow.clockId);
      assert.ok((await reports())[0].text.includes(flow.answer));
      console.log('Scheduled workflow: one agent result in the scheduled chat', flow.clockId);
    }
    assert.equal(flow.submitted, process.env.CHAT_WAIT ? 2 : 1);
    assert.equal(flow.results.filter(row => row.action === 'workflow.answer' && !row.ok).length, flow.submitted);
    const notes = async id => (await wakeHistory(id)).filter(row => row.type === 'synthetic' && row.metadata?.runId === flow.id);
    assert.equal((await notes(flow.owner)).length, 1);
    assert.equal((await notes(flow.otherId)).length, 0);
    await profileRequest(`/api/openchamber/workflows/${flow.id}/answer`, 409, { key: flow.latest.questions[0].key, note: 'Again' });
    console.log('Workflow: one accepted worker answer, result read in chat, no duplicate or unrelated delivery');
  }
  if (process.env.CHAT_ACTIONS) {
    const seed = { title: 'Local plan', answer: actions.seedAnswer };
    const saved = await folders();
    assert.equal(saved[sibling], undefined);
    const filed = saved[root].find(row => row.id === actions.folder);
    assert.deepEqual(new Set(filed.sessionIds), new Set([actions.copy, `worktree:${tree}`]));
    assert.equal((await sessionData(actions.copy)).metadata.openchamber.work.state, 'done');
    const sessionId = actions.copy;
    const [listing, removed, , empty, tracked] = await runActions(actions.source, 'Restore trip', [
      ['folder.list'], ['folder.move', { sessionId, folder: null }],
      ['folder.move', { directory: tree, folder: null }], ['folder.list'], ['session.track', { sessionId }],
      ['session.markDone', { sessionId: actions.sibling }, false],
      ['folder.move', { sessionId: actions.sibling, folder: actions.folder }, false],
    ]);
    assert.equal(listing.folders[0].memberCount, 2);
    assert.equal(removed.folder, null);
    assert.equal(empty.folders[0].memberCount, 0);
    assert.equal(tracked.inWork, true);
    assert.equal((await sessionData(sessionId)).metadata.openchamber.work.state, 'open');
    const control = page.locator('[data-settings-item="sessions.agent-control-tool"] [role=switch]');
    const openControl = async enabled => {
      await page.keyboard.press('Control+,');
      await control.waitFor();
      assert.equal(await control.getAttribute('aria-checked'), String(enabled));
    };
    const changeControl = async enabled => {
      const [saved] = await Promise.all([
        page.waitForResponse(res => new URL(res.url()).pathname === '/api/config/settings' &&
          res.request().method() === 'PUT' && res.request().postDataJSON().agentControlToolEnabled === enabled),
        control.click(),
      ]);
      assert.equal(saved.status(), 200);
      assert.equal((await saved.json()).agentControlToolEnabled, enabled);
      assert.equal((await profileRequest(settingsPath, 200)).agentControlToolEnabled, enabled);
      await runActions(actions.source, `Control live ${enabled}`, [['folder.list', {}, enabled]]);
      await page.goto('about:blank');
      await cleanup.at(-1)();
      restarted = await launch(process.argv[2], [], serverEnv);
      await page.goto(restarted, { waitUntil: 'domcontentloaded' });
      await signIn();
      assert.equal((await profileRequest(settingsPath, 200)).agentControlToolEnabled, enabled);
      await openControl(enabled);
    };
    await profileRequest(settingsPath, 400, { agentControlToolEnabled: 'false' }, 'PUT');
    assert.deepEqual(failedSettings.pop(), [400, ['agentControlToolEnabled']]);
    await openControl(true);
    await changeControl(false);
    await runActions(actions.source, 'Control revoked', [
      ['folder.create', { name: 'Forbidden' }, false], ['session.markDone', { sessionId }, false],
      ['file.open', { path: fileName }, false],
    ]);
    assert.equal((await folders())[root].length, 1);
    assert.equal(fileEvents.length, 1);
    assert.equal((await sessionData(sessionId)).metadata.openchamber.work.state, 'open');
    await changeControl(true);
    await button('Close settings').click();
    const [restoredFolders] = await runActions(actions.source, 'Control restored', [['folder.list']]);
    assert.equal(restoredFolders.folders[0].id, actions.folder);
    await switchSession(seed, actions.source);
    await page.locator('.model-controls__model-trigger:visible').last().filter({ hasText: 'Local' }).waitFor();
    await composer.fill(actions.resume);
    await button('Send message').click();
    await visible(`Restored idle: ${actions.seed}`);
    assert.equal(actions.results.length, 14);
    assert.equal(actions.results[8].data.messages[0].text, actions.seed);
    assert.equal(actions.results[9].data.sessionStatus.type, 'idle');
    assert.match(actions.results[10].error.message, /^Session not found/);
    assert.equal(actions.results[11].error.message, 'prompt is required');
    assert.match(actions.results[12].error.message, /^Session not found/);
    assert.ok(!JSON.stringify(actions.results[12]).includes(plans[1].answer));
    const command = actions.results[13].data;
    assert.equal(command.dispatchedAsCommand, true);
    assert.equal(command.assignmentId, undefined);
    await waitUntil(async () => JSON.stringify(await wakeHistory(command.sessionId)).includes(commandReply));
    assert.equal((await wakeHistory(command.sessionId)).filter(row => row.type === 'user').length, 2);
    await switchSession(seed, actions.copy);
    await visible(actions.branchAnswer);
    await page.locator('.model-controls__model-trigger:visible').last().filter({ hasText: 'Alternate' }).waitFor();
    await composer.fill(actions.follow);
    await button('Send message').click();
    await visible(actions.answer);
    assert.equal(posts.at(-1), actions.copy);
    assert.ok(!(await wakeHistory(actions.source)).some(row => row.text === actions.follow));
    console.log('Restart: agent reread copy, browser continued only the copy with Alternate');
  }
  if (process.env.CHAT_SQUAD) {
    await squadPrompt(squad.decision);
    await waitUntil(async () => (await squadAlerts(squad.owner)).some(row => row.text.startsWith(`Squad update.\nSquad ${squad.id}#1:`)));
    await squadPrompt(squad.check);
    await waitUntil(async () => (await squadAlerts(squad.owner)).some(row => row.text.includes('Only one sample available')));
    assert.ok(!squad.running);
    await squadPrompt(squad.close);
    await waitUntil(() => squad.running);
    const result = squad.results.find(result => result.action === 'squad.result');
    assert.ok(JSON.stringify(result).includes('Blue selected'));
    const spent = result.data.tasks[0].spent;
    assert.ok(!spent.missing && spent.tokens > 0 && spent.tokens % 29 === 0, JSON.stringify(spent));
    const attempts = result.data.tasks[0].history.map(row => row.spent);
    assert.ok(attempts.length === 2 && attempts.every(row => !row.missing && row.tokens > 0), JSON.stringify(attempts));
    assert.equal(attempts.reduce((sum, row) => sum + row.tokens, 0), spent.tokens);
    console.log('Squad worker usage across two attempts:', spent, attempts);
    await squadPrompt(squad.stop);
    await waitUntil(() => squad.interrupted && squad.results.some(result => result.action === 'squad.stop'));
    await waitUntil(async () => (await squadAlerts(squad.owner)).some(row => row.text.startsWith(`Squad update.\nSquad ${squad.id}#2:`)));
    const alerts = await squadAlerts(squad.owner);
    const decision = key => `Squad needs a decision.\n${squad.id}/${key}\n`;
    for (const expected of [decision('author'), decision('dependent'), `Squad update.\nSquad ${squad.id}#1:`,
      decision('sample'), `Squad update.\nSquad ${squad.id}#2:`]) {
      assert.equal(alerts.filter(row => row.text.startsWith(expected)).length, 1, JSON.stringify({ expected, alerts }));
    }
    assert.equal(alerts.length, 5, JSON.stringify(alerts));
    squad.alerts = alerts.map(row => row.text.split('\nFull report:')[0]);
    squad.deliveries = [alerts.length, (await squadAlerts(squad.other)).length];
    assert.deepEqual(squad.deliveries, [5, 0]);
    assert.equal(squad.reports.length, 7);
    const squadId = managed.id;
    const [snapshot] = await runActions(managed.owner, 'Recover print', [
      ['squad.status', { squadId }], ['squad.resume', { squadId, wakeOnDone: true }],
    ]);
    assert.equal(snapshot.state, 'stopped');
    await waitUntil(async () => (await squadAlerts(managed.owner)).some(row => row.text.includes(managed.proof)), 60);
    assert.deepEqual(managed.runs, { proof: 2, paper: 1, insert: 1, ink: 2 });
    assert.equal(managed.decisions, 1);
    assert.ok(managed.waits > 0);
    const [unit] = await runActions(managed.owner, 'Review and reuse', [
      ['squad.result', { squadId }],
      ['squad.enqueue', { squadId, squad: { outcome: managed.extra, authority: 'Reuse prior evidence' } }],
    ]);
    assert.ok(JSON.stringify(unit).includes(managed.proof), JSON.stringify(unit));
    await waitUntil(async () => (await squadAlerts(managed.owner)).some(row => row.text.includes(managed.reused)));
    const [first, second] = await runActions(managed.owner, 'Check earlier print', [
      ['squad.result', { squadId, squad: { batch: 1 } }], ['squad.result', { squadId, squad: { batch: 2 } }],
    ]);
    for (const [record, summary] of [[first, managed.proof], [second, managed.reused]]) {
      assert.equal(record.result.source, 'coordinator');
      assert.equal(record.result.conclusion, 'met');
      assert.equal(record.result.summary, summary);
      assert.deepEqual(record.result.evidence, ['Print records checked']);
    }
    for (const [id, summaries] of [[managed.owner, [managed.proof, managed.reused]], [managed.peer, [managed.insert]]]) {
      const notices = (await wakeHistory(id)).filter(row => row.type === 'synthetic');
      for (const summary of [managed.proof, managed.reused, managed.insert, managed.question]) {
        assert.equal(notices.filter(row => row.text.includes(summary)).length, Number(summaries.includes(summary)), JSON.stringify(notices));
      }
    }
    console.log('Recovered interrupted work, answered internally, delivered one result per request');
    console.log('Squad: decision after restart, result read, running worker stopped, no duplicate or misdirected wake');
  }
  if (process.env.CHAT_QUOTA) {
    const wakes = async id => (await wakeHistory(id)).filter(row => row.type === 'synthetic');
    await waitUntil(async () => !(await profileRequest('/api/session/active', 200)).data[quota.owner]);
    await profileRequest(`/api/session/${quota.owner}/prompt`, 200, { text: quota.review });
    await waitUntil(() => quota.results.length === quotaSteps().length);
    const rows = await wakes(quota.owner);
    assert.equal(rows.length, 2);
    assert.match(rows.find(row => row.metadata.watchId === 'drop').text, /usage threshold reached. 9% remaining/);
    assert.match(rows.find(row => row.metadata.watchId === 'reset').text, /usage window reset/);
    assert.deepEqual(await wakes(quota.other), []);
    assert.equal(quota.results[6].data.events.length, 2);
    assert.deepEqual(quota.results[8].data.subscriptions, []);
    quota.proof = { reads: quota.reads, calls: quota.results.map(r => r.action), wakes: rows.map(r => r.metadata.watchId),
      cancelled: quota.results[4].data.stopped, unrelatedStop: quota.unrelatedStop.data.stopped, other: 0 };
    console.log('Quota: both events read by owner, no cancelled or unrelated delivery', quota.proof);
  }
  if (process.env.CHAT_WAIT) {
    const wakes = async () => (await wakeHistory(wake.id)).filter(row => row.type === 'synthetic');
    await waitUntil(async () => !(await profileRequest('/api/session/active', 200)).data[wake.id]);
    await profileRequest(`/api/session/${wake.id}/prompt`, 200, { text: wake.review });
    await waitUntil(() => wake.results.at(-1)?.action === 'schedule.delete');
    const [read, stop, cancelled, list, tasks] = wake.results.slice(wakeSteps().length);
    assert.equal(cancelled.data.stopped, 1);
    assert.deepEqual(wake.automations(), []);
    assert.equal(wake.reports, 1);
    assert.equal(read.data.events.filter(e => e.text.includes(wake.report)).length, 1);
    assert.deepEqual(stop.data.stopped, [wake.watch]);
    assert.deepEqual(list.data.waiting, []);
    assert.equal(tasks.data.tasks.find(task => task.id === wake.task).targetSessionId, wake.target);
    const rows = await wakes();
    assert.equal(rows.length, 4);
    assert.equal(rows.filter(row => row.metadata.waitId === wake.script && row.metadata.outcome === 'fired' &&
      row.metadata.summary === 'Script after restart').length, 1);
    assert.equal(rows.filter(row => row.metadata.waitId === wake.timer && row.text.includes('Timer after restart')).length, 1);
    assert.equal(rows.filter(row => row.metadata.waitId === wake.alarm && row.text.includes(wake.report)).length, 1);
    assert.equal(rows.filter(row => row.metadata.watchId === wake.watch && row.text.includes(wake.report)).length, 1);
    const prompts = await scheduledPrompts();
    assert.equal(prompts.length, 2);
    assert.equal(prompts.filter(row => row.id !== wake.manual && row.time.created >= wake.due).length, 1);
    wake.proof = { wakes: rows.map(row => row.metadata.type ?? row.metadata.source), calls: wake.calls.map(([action]) => action),
      cancelled: true, rejectedSibling: true, wrongSession: 404, coreAutomations: [2, 0], scriptStops: 2, manual: 1, automatic: 1 };
    console.log('Restart: one script, timer, alarm and watch batch, two script stops, no remaining Core automation');
  }
  if (process.env.CHAT_TEAM) {
    await checkPublications();
    await checkLeadChat();
    team.compacting = true;
    await profileRequest(`/api/session/${team.id}/compact`, 200, {});
    await waitTeam(async () => (await teamHistory()).some(row => row.type === 'compaction' && row.status === 'completed' && row.summary.includes(team.recap)));
    team.compacting = false;
    await checkPublications();
    const before = team.results.length;
    await profileRequest(`/api/session/${team.id}/prompt`, 200, { text: team.check });
    await waitTeam(() => team.results.length > before);
    const recalled = JSON.parse(team.results[before]);
    assert.equal(recalled.action, 'lead.decisions');
    assert.equal(recalled.ok, true);
    assert.equal(recalled.data.decisions.filter(item => item.decision === team.decision).length, 1);
    if (checkBoard) {
      await waitTeam(() => team.results.length > before + 1);
      const board = JSON.parse(team.results[before + 1]);
      assert.equal(board.action, 'lead.board');
      assert.equal(board.ok, true);
      assert.ok(!board.data.board.includes(team.workerId));
      console.log('lead.board: judged report stayed off the board after restart and compaction');
      if (process.env.CHAT_SQUAD) {
        const [legacy, attempts] = await runActions(team.id, 'Read legacy records', [
          ['squad.result', { squadId: team.pool.replace(/^pool_/, 'squad_'), squad: { batch: 1 } }],
          ['squad.result', { squadId: team.pool.replace(/^pool_/, 'squad_'), squad: { key: 'verify' } }],
        ]);
        assert.equal(legacy.result.source, 'records');
        assert.ok(legacy.result.evidence.some(line => line.includes(team.second)));
        assert.deepEqual(attempts.tasks[0].history.map(row => row.report.summary), [team.first, team.second]);
      }
    }
    if (!scheduled) {
      const reports = (await teamHistory()).filter(row => row.type === 'synthetic' && row.text.includes(team.summary));
      assert.equal(reports.length, 1);
    }
    assert.equal((await published()).length, 1);
    assert.equal(team.notices, 1);
    console.log('Lead recovered the decision after restart and compaction without repeating the report or reply');
  }
  await checkProfile();
  assert.deepEqual(failedSettings, []);
  assert.ok(savedFields.has('lastDirectory') && savedFields.has('homeDirectory'));
  console.log('Settings and context: directory writes, separate notes, logout, restart verified');
  for (const i of [0, 1, 0]) {
    await switchSession(plans[i]);
    await taskPanel.getByText(plans[i].content, { exact: true }).waitFor();
    await page.getByText(plans[1-i].content, { exact: true }).waitFor({ state: 'hidden' });
  }
  console.log('Tasks: live todowrite in both projects, restart, A/B/A switch', reads);
  await switchSession(cases[1]);
  await visible(rewind ? edited : stopPrompt);
  if (rewind) {
    await visible(editedReply);
    assert.equal(await bubble(stopPrompt).count(), 0);
    const history = await fetch(`${restarted}/api/session/${restored[1]}/message`, { headers: native });
    assert.equal(history.status, 200);
    const text = await history.text();
    assert.ok(text.includes(editedReply) && text.includes(edited));
    assert.ok(!text.includes(stopPrompt) && !text.includes(unfinished));
    assert.equal(await readFile(note, 'utf8'), localEdit);
  }
  await composer.fill(continued);
  await button('Send message').click();
  await visible(nextReply);
  assert.equal(posts.at(-1), restored[1]);
  console.log('Stop: continued in the same conversation after a server restart');
  await checkMcp(true);
  const forkIds = [copy.id, partial.id, source];
  assert.equal(new Set(forkIds).size, 3);
  for (const [index, id] of forkIds.entries()) {
    await switchSession(cases[1], id);
    if (index === 0) {
      await visible('Fork notice');
      await choose('agent-label', /^plan$/i);
      await choose('model-trigger', 'Alternate');
    } else if (index === 1) {
      await button('Manage session goal').waitFor();
      await page.getByText(branches[0].answer, { exact: true }).filter({ visible: true }).waitFor({ state: 'hidden' });
    } else {
      await visible(nextReply);
    }
    const turn = branches[index];
    await composer.click();
    await page.keyboard.insertText(turn.prompt);
    await button('Send message').click();
    await visible(turn.answer);
    assert.equal(posts.at(-1), id);
    const history = (await profileRequest(`/api/session/${id}/message`, 200)).data;
    for (const [other, check] of branches.entries()) {
      assert.equal(JSON.stringify(history).includes(check.prompt), index === other);
    }
  }
  assert.equal(branchCalls.length, 3);
  assert.deepEqual(branchCalls.map(row => row.model), ['alternate', 'local', 'local']);
  assert.ok(branchCalls.every(row => row.first));
  if (rewind) assert.deepEqual(branchCalls.map(row => row.later), [true, false, true]);
  assert.equal(attempts.length, 3);
  assert.equal((await sessionData(copy.id)).agent, 'plan');
  assert.equal((await sessionData(source)).agent, 'build');
  assert.equal((await sessionData(copy.id)).metadata.openchamber.goal, undefined);
  await checkFork(partial.id, 1);
  const listed = (await profileRequest('/api/session', 200)).data;
  assert.deepEqual(listed.filter(item => item.fork?.sessionID === source).map(item => item.id).sort(), [copy.id, partial.id].sort());
  console.log('Fork: independent prompts in both copies and the original after restart');
  if (process.env.CHAT_WORKFLOW) {
    await page.goto('about:blank');
    await cleanup.at(-1)();
    const journal = `${profile}/workflow-runs-native/${flow.id}`;
    const load = async () => JSON.parse(await readFile(`${journal}.json`, 'utf8'));
    const run = await load();
    assert.equal(run.delivered, true);
    await writeFile(`${journal}.json`, (await readFile(`${journal}.json`, 'utf8')).replace('"delivered":true', '"delivered":false'));
    await rename(`${journal}.done`, `${journal}.pending`);
    restarted = await launch(process.argv[2], [], serverEnv);
    await waitUntil(async () => (await load()).delivered);
    const history = await fetch(`${restarted}/api/session/${flow.owner}/message`, { headers: native });
    const reports = (await history.json()).data.filter(row => row.metadata?.runId === flow.id);
    assert.deepEqual(reports.map(row => row.id), [run.message]);
    console.log('Workflow recovered lost acknowledgement without a second report');
  }
  assert.ok(reads.length >= 4 && reads.every(status => status === 200), JSON.stringify(reads));
  checkProvider();
  const report = { binary, reconnectProof, interrupted: true, continuedAfterRestart: true, conversationEdit: rewind,
    wait: wake.proof,
    workflow: flow.id ? { actions: flow.results.map(({ action, ok }) => ({ action, ok })), reports: 1,
      submitted: flow.submitted, scheduled: Boolean(flow.clockId), recovered: true } : undefined,
    actions: actions.copy ? actions.results.map(({ action, ok }) => ({ action, ok })) : undefined,
    sidebar: actions.copy ? { windows: actions.windows, restoredMembers: 2, controlRevoked: true } : undefined,
    quota: quota.proof,
    squad: process.env.CHAT_SQUAD ? {
      coordinated: { runs: managed.runs, decisions: managed.decisions, waits: managed.waits, plans: managed.plans },
      calls: squad.calls, reports: squad.reports.length, stopped: squad.interrupted, workerDenied: squad.workerDenied,
      attempts: [squad.author, squad.verifier, squad.dependent], leadDeliveries: squad.deliveries, alerts: squad.alerts, closeRequiresChoice: squad.needsChoice,
    } : undefined,
    lead: team.id ? { wake: scheduled ? 'schedule' : 'worker', replyIds: team.replyIds, visibleReplies: team.visibleReplies } : undefined,
    forks: { created: 2, attempts: attempts.length, models: branchCalls.map(row => row.model), restored: true },
    catalog: { commandExecuted: true, integrationListed: true, mcpRuntime: true, mcpSaved: true },
    taskReads: reads, ui: digest(await readFile(`${process.env.OC_UI_DIST}/index.html`)),
    browser: browser.version(), sessions: restored.map((id, i) => ({ idHash: digest(id), restored: true,
      completions: notices.filter(n => n.sessionId === id && n.body === noticeText(cases[i].answer)).length,
      promptPosts: posts.filter(other => other === id).length, deliveries: calls.filter(c => !c.title && c.index === i).length,
      titles: calls.filter(c => c.title && c.index === i).length })), switchedBack: true, socketRevoked: true,
    queue, chromeOriginWithoutFetchSite: observed, origins: ['exact', 'otherPort', 'foreign', 'null', 'absent'], matrix, logout: refused };
  if (process.env.CHAT_RECORD) await writeFile(process.env.CHAT_RECORD, JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600 });
  console.log('Chat: two sessions restored and sign-out enforced', report);
}
