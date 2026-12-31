import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { actions, attachment, branchCalls, branches, busy, calls, callTool, cases, checkBoard, cleanup,
  commandMarker, commandReply, continued, delivered, discarded, edited, editedReply,
  firstBlock, flow, flowScript, hold, home, interrupted, lastBlock, login, managed,
  managedTurn, nextReply, plans, queued, quota, quotaSteps, readReply, released, render, resume,
  scheduled, scripts, sibling, squad, stopPrompt, team, token, toolReply, unfinished, wake,
  wakeSteps } from './fixtures.mjs';

export async function startProviders({
    privatePages, secondProject,
  }) {
  await mkdir(home);
  const phoneAlerts = [];
  const phones = [];
  if (process.env.CHAT_PUSH) {
    const { networkInterfaces } = await import('node:os');
    const { lookup } = await import('node:dns/promises');
    const { createSecureServer } = await import('node:http2');
    assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
    assert.equal((await lookup('api.push.apple.com')).address, '11.0.0.2');
    const dir = process.env.CHAT_PUSH;
    const provider = createSecureServer({ key: await readFile(`${dir}/fixture.key`), cert: await readFile(`${dir}/fixture.pem`) });
    provider.on('stream', async (stream, headers) => {
      assert.equal(headers[':method'], 'POST');
      assert.ok(headers.authorization?.startsWith('bearer '));
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const data = JSON.parse(Buffer.concat(chunks));
      if (data.aps.alert) phoneAlerts.push({ path: headers[':path'], data });
      stream.respond({ ':status': 200 });
      stream.end();
    });
    provider.listen(443, '11.0.0.2');
    await once(provider, 'listening');
    cleanup.push(() => provider.close());
  }
  if (process.env.CHAT_QUOTA) {
    const { networkInterfaces } = await import('node:os');
    const { lookup } = await import('node:dns/promises');
    const { createServer: serveQuota } = await import('node:https');
    assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
    assert.equal((await lookup('pass.wafer.ai')).address, '11.0.0.1');
    const dir = process.env.CHAT_QUOTA;
    const provider = serveQuota({ key: await readFile(`${dir}/fixture.key`), cert: await readFile(`${dir}/fixture.pem`) }, (req, res) => {
      assert.equal(req.url, '/v1/inference/quota');
      assert.equal(req.headers.authorization, 'Bearer synthetic-quota');
      quota.reads++;
      quota.end ??= Date.now() + 30000;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        current_period_used_percent: quota.changed ? 91 : 16,
        window_end: new Date(quota.end + (quota.changed ? 18000000 : 0)).toISOString(),
      }));
    });
    provider.on('tlsClientError', error => console.log('Quota TLS:', error.message));
    provider.listen(443, '11.0.0.1');
    await once(provider, 'listening');
    cleanup.push(() => { provider.closeAllConnections(); provider.close(); });
  }
  let fixtureFailure;
  const respond = async (req, res) => {
    if (req.url === '/mcp') {
      if (req.method !== 'POST') { res.writeHead(405).end(); return; }
      let payload = '';
      for await (const chunk of req) payload += chunk;
      const { id, method, params } = JSON.parse(payload);
      if (id === undefined) { res.writeHead(202).end(); return; }
      const result = method === 'initialize'
        ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'catalog', version: '1' } }
        : { tools: [] };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }));
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    assert.ok(!JSON.stringify(req.headers).includes(token) && !raw.includes(login));
    const request = JSON.parse(raw);
    const user = JSON.stringify(request.messages.findLast(row => row.role === 'user')?.content ?? '');
    const script = [...scripts.values()].find(item => user.includes(item.prompt));
    if (script) {
      if (request.messages[0]?.content.startsWith('You name conversations')) return toolReply(res, request, null, script.title);
      const last = request.messages.at(-1);
      if (last.role === 'tool') {
        const [action, , ok = true] = script.steps[script.results.length];
        const result = readReply(last);
        if (result.action !== undefined || ok) assert.equal(result.action, action, last.content);
        else assert.ok(result.error?.message && !result.data, last.content);
        assert.equal(result.ok, ok, last.content);
        script.results.push(result);
        console.log(script.title, action, result.ok, result.error?.message ?? '');
      }
      return toolReply(res, request, script.steps[script.results.length], script.answer);
    }
    if (process.env.CHAT_SQUAD && [managed.first, managed.second, managed.extra, managed.ownerTitle, managed.peerTitle]
      .some(text => text && raw.includes(text))) return managedTurn(request, res, raw);
    const clockFlow = process.env.CHAT_WAIT && !raw.includes(wake.start) &&
      request.messages.filter(message => message.role === 'user' && JSON.stringify(message.content).includes(wake.run)).length >= 2;
    if (process.env.CHAT_WORKFLOW && (clockFlow || [flow.start, flow.work, flow.other].some(text => raw.includes(text)))) {
      const last = request.messages.at(-1);
      let step;
      let content = 'Sample review';
      if (request.tools?.length && !request.messages[0]?.content.startsWith('You name conversations')) {
        const owner = raw.includes(flow.start);
        const prior = last.role === 'tool' && readReply(last);
        if (prior) {
          console.log('Workflow:', prior.action, prior.ok);
          const invalidAnswer = prior.action === 'workflow.answer' && !prior.ok;
          if (invalidAnswer) assert.match(prior.error.message, /does not match the schema/);
          else assert.equal(prior.ok, !raw.includes(flow.other), last.content);
          if (prior.action === 'workflow.run') flow[clockFlow ? 'clockId' : 'id'] = prior.data.runId;
          if (prior.action === 'workflow.answer' && prior.ok) flow.submitted++;
          flow.results.push(prior);
        }
        if (clockFlow) {
          if (!prior && !flow.clockId) step = ['workflow.run', { script: flowScript.replace("await ask('Which sample?')", "'Scheduled'") }];
        } else if (owner) {
          if (!prior && !flow.id) step = ['workflow.check', { script: flowScript }];
          else if (prior?.action === 'workflow.check') step = ['workflow.run', { script: flowScript }];
          else if (!prior && raw.includes(flow.answer)) step = ['workflow.result', { runId: flow.id }];
          else if (prior?.action === 'workflow.result') {
            assert.equal(prior.data.result[0].note, 'Sample one');
            assert.equal(prior.data.result[1].result, flow.answer);
            content = flow.answer;
          }
        } else if (raw.includes(flow.other)) {
          if (!prior) step = ['workflow.result', { runId: flow.id }];
        } else if (!prior) step = ['workflow.answer', { answer: { result: 1 } }];
        else if (prior.action === 'workflow.answer' && !prior.ok) step = ['workflow.answer', { answer: { result: flow.answer } }];
      }
      const delta = { role: 'assistant' };
      if (step) {
        const [action, parameters] = step;
        const name = action === 'workflow.answer' ? 'openchamber_workflow_answer' : 'openchamber_workflow';
        assert.ok(request.tools.find(t => t.function.name === name), `Missing ${name}`);
        delta.tool_calls = [{ index: 0, id: `call_${randomUUID()}`, type: 'function',
          function: { name, arguments: JSON.stringify({ action, parameters }) } }];
      } else delta.content = content;
      const choices = [{ index: 0, delta, finish_reason: step ? 'tool_calls' : 'stop' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const usage = { prompt_tokens: 31, completion_tokens: 7, total_tokens: 38 };
      res.end(`data: ${JSON.stringify({ id: 'chatcmpl-flow', model: 'local', choices, usage })}\n\ndata: [DONE]\n\n`);
      return;
    }
    if (process.env.CHAT_RENDER && (raw.includes(render.prompt) || raw.includes(render.deny) || raw.includes(render.worker))) {
      const tools = request.tools?.map(item => item.function.name) ?? [];
      const delta = { role: 'assistant', content: 'Local pages' };
      if (tools.length && !request.messages[0]?.content.startsWith('You name conversations')) {
        const last = request.messages.at(-1);
        const probe = JSON.stringify(last).includes(render.deny);
        const offered = tools.includes('openchamber_render');
        const active = (key, marker) => request.messages.reduce((current, message) => {
          const text = message.content;
          if (typeof text !== 'string' || (message.role !== 'system' && !text.startsWith('<system-update>'))) return current;
          if (text.includes(`The context under "${key}" no longer applies.`)) return false;
          return current || text.includes(marker);
        }, false);
        const guidance = active('openchamber.render','one inline HTML page per answer');
        assert.equal(active('openchamber.cards','For openchamber_render, call directly'),guidance);
        render.checks.push({ probe, offered, guidance });
        const worker = tools.includes('openchamber_report') && raw.includes(render.worker);
        const delegate = !worker && raw.includes(render.delegate);
        if (last.role === 'tool') {
          if (worker) render.workerResults.push(JSON.parse(last.content));
          else if (delegate) render.workerId = readReply(last).data.sessionId;
          else render.results.push(last.content);
        }
        const steps = worker ? render.workerCalls : render.steps;
        const step = privatePages ? ['Private page'][steps.length] : probe && offered && !guidance ? 'Disabled' : ['Show','Live','Later'][steps.length];
        if (delegate && JSON.stringify(last).includes(render.delegate)) {
          delete delta.content;
          const parameters = { prompt:render.worker, ownWork:true, model:'fixture/local', agent:'build', title:'Page worker' };
          Object.assign(delta, callTool(request, 'openchamber', 'session.create', parameters));
        } else if (step && offered) {
          const id = `call_${randomUUID()}`;
          steps.push(id);
          const html = step === 'Disabled' ? '<h1>Must not appear</h1>' : step === 'Show' ? '<h1>Visible page</h1>' :
            `<button onclick="openchamber.submit({choice:'${step}'},'Selected ${step}')">Choose ${step}</button>`;
          const parameters = { title: step, html, awaitAnswer: step === 'Live', answerLater: step === 'Later' };
          if (privatePages) Object.assign(parameters, { html: '<p>Private fixture</p>', share: { recipients: ['Reader'], expectAnswer: false } });
          delete delta.content;
          delta.tool_calls = [{ index: 0, id, type: 'function', function: {
            name: 'openchamber_render', arguments: JSON.stringify({ action: 'render.page', parameters }),
          } }];
        } else delta.content = probe ? 'Access checked' : 'Displayed pages';
        console.log('Page request',render.checks.at(-1));
      }
      const choices = [{ index: 0, delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ id: 'chatcmpl-page', object: 'chat.completion.chunk', created: 1, model: 'local', choices })}\n\ndata: [DONE]\n\n`);
      return;
    }
    if (process.env.CHAT_ACTIONS && raw.includes(actions.seed) && !raw.includes(commandMarker)) {
      const last = request.messages.at(-1);
      const continuation = raw.includes(actions.follow);
      const forked = raw.includes(actions.branch) && !raw.includes(actions.start);
      const title = request.messages[0]?.content.startsWith('You name conversations');
      let step;
      let content = 'Local plan';
      if (!title && !raw.includes(actions.start) && !forked) content = actions.seedAnswer;
      else if (!title && forked) {
        assert.ok(raw.includes(actions.seedAnswer) && !raw.includes(actions.start));
        assert.equal(request.model, 'alternate');
        content = continuation ? actions.answer : actions.branchAnswer;
      } else if (!title && request.tools?.length) {
        const results = actions.results;
        if (last.role === 'tool') {
          const result = readReply(last);
          assert.equal(result.ok, ![3, 4, 10, 11, 12].includes(results.length), last.content.slice(0, 500));
          results.push(result);
          console.log('Local action', result.action, result.ok);
        }
        const projectId = results[0]?.data.projects[0]?.id;
        const favorite = results[1]?.data.favoriteModels[0];
        const model = favorite && `${favorite.providerID}/${favorite.modelID}`;
        const sessionId = results[5]?.data.sessionId;
        const source = actions.source;
        const steps = [
          ['projects.list'], ['models.list'], ['session.messages', { sessionId: source, role: 'user', last: true }],
          ['session.status', { sessionId: source, directory: sibling }],
          ['session.fork', { sessionId: source, projectId: secondProject.id, prompt: actions.branch }],
          ['session.fork', { sessionId: source, projectId, model, messageId: results[2]?.data.messages[0].id, prompt: actions.branch }],
          ['session.status', { sessionId }], ['session.messages', { sessionId, role: 'user', last: true }],
          ['session.messages', { sessionId, role: 'user', last: 1, offset: 1 }], ['session.status', { sessionId }],
          ['session.status', { sessionId: 'ses_unavailable' }], ['session.fork', { sessionId }],
          ['session.messages', { sessionId: actions.sibling }],
          ['session.fork', { sessionId: source, projectId, messageId: results[2]?.data.messages[0].id, prompt: '/catalog-check' }],
        ];
        if (results.length < 8 || raw.includes(actions.resume)) step = steps[results.length];
        if (!step) content = raw.includes(actions.resume)
          ? `Restored ${results[9].data.sessionStatus.type}: ${results[8].data.messages[0].text}`
          : `Copied ${model}: ${results[7].data.messages[0].text}`;
      }
      const delta = step ? callTool(request, 'openchamber', ...step) : { role: 'assistant', content };
      const choices = [{ index: 0, delta, finish_reason: step ? 'tool_calls' : 'stop' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ id: 'chatcmpl-actions', model: request.model, choices })}\n\ndata: [DONE]\n\n`);
      return;
    }
    if (process.env.CHAT_QUOTA && (raw.includes(quota.prompt) || raw.includes(quota.unrelated))) {
      const tools = request.tools?.map(item => item.function) ?? [];
      const last = request.messages.at(-1);
      let step;
      if (tools.length && !request.messages[0]?.content.startsWith('You name conversations')) {
        if (raw.includes(quota.unrelated)) {
          if (last.role === 'tool') quota.unrelatedStop = readReply(last);
          else step = ['watch.stop', { watchId: 'drop' }];
        } else if (last.role === 'tool') {
          const prior = readReply(last);
          if (!prior.ok || prior.action !== quotaSteps()[quota.results.length]?.[0] ||
              prior.action === 'usage.read' && !prior.data.providers[0].ok) {
            quota.failure = last.content;
            res.writeHead(500).end();
            return;
          }
          quota.results.push(prior);
          console.log('Quota:', prior.action, quota.reads);
        }
        if (raw.includes(quota.prompt) && (quota.results.length < 6 || raw.includes(quota.review))) step = quotaSteps()[quota.results.length];
      }
      let delta = { role: 'assistant', content: 'Usage checked' };
      if (step) {
        delta = callTool(request, step[0] === 'usage.read' ? 'openchamber_usage' : 'openchamber', ...step);
      }
      const choices = [{ index: 0, delta, finish_reason: step ? 'tool_calls' : 'stop' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ id: 'chatcmpl-quota', model: 'local', choices })}\n\ndata: [DONE]\n\n`);
      return;
    }
    if (process.env.CHAT_SQUAD && [squad.start, squad.goal].some(text => raw.includes(text))) {
      const tools = request.tools?.map(item => item.function.name) ?? [];
      const last = request.messages.at(-1);
      let step;
      if (tools.length && !request.messages[0]?.content.startsWith('You name conversations')) {
        const owner = raw.includes(squad.start);
        const prior = last.role === 'tool' && readReply(last);
        if (prior) {
          const refused = owner ? prior.action === 'squad.resolve' && !squad.needsChoice : prior.action === 'squad.stop';
          assert.equal(prior.ok, !refused, last.content);
          if (owner && refused) {
            assert.match(prior.error.message, /dependents/);
            squad.needsChoice = true;
          }
          if (owner) squad.results.push(prior);
          else if (prior.action === 'report.send') squad.reports.push(prior);
          else if (prior.action === 'squad.stop') squad.workerDenied = true;
          else if (prior.action === 'squad.result') assert.equal(prior.data.tasks[0].summary, 'Sample revision 2');
          if (prior.action === 'squad.create') squad.id = prior.data.squadId;
        }
        const command = (action, data) => [action, { squadId: squad.id, squad: data }];
        if (owner && !prior) {
          if (JSON.stringify(last).includes(squad.stop)) step = command('squad.stop');
          else if (JSON.stringify(last).includes(squad.accept)) step = command('squad.accept', { key: 'author', reason: 'Reviewed the revision' });
          else if (JSON.stringify(last).includes(squad.close)) step = command('squad.resolve', { key: 'sample', decision: 'close', reason: 'Use the partial sample' });
          else if (JSON.stringify(last).includes(squad.check)) step = command('squad.result', { key: 'dependent' });
          else if (JSON.stringify(last).includes(squad.decision)) step = command('squad.knowledge', { after: 0 });
          else if (!squad.id) step = ['squad.create', { squad: {
            goal: squad.goal, approvedModels: ['fixture/local'], limit: 1, tasks: [
              { key: 'author', outcome: 'Prepare the sample.', authority: 'Select the material.', requireAcceptance: true, wakeOnDone: true },
              { key: 'inspect', outcome: 'Inspect the sample.', authority: 'Judge quality.', verifies: 'author', maxRework: 1,
                wakeOnDone: { group: 'review', total: 2, note: 'Compare the final color' } },
              { key: 'dependent', outcome: 'Ask for a color.', authority: 'Choose a supplier.', dependsOn: ['author'],
                wakeOnDone: { group: 'review', total: 2 } },
            ],
          } }];
        } else if (owner && prior.action === 'squad.create') {
          step = ['pool.status', { poolId: squad.id }];
        } else if (owner && prior.action === 'squad.knowledge') {
          assert.equal(prior.data.facts.filter(fact => fact.text === squad.fact).length, 1);
          step = command('squad.answer', { key: 'dependent', answer: squad.decision });
        } else if (owner && prior.action === 'squad.resolve' && !prior.ok) {
          assert.ok(!squad.running);
          step = command('squad.resolve', { key: 'sample', decision: 'close', dependents: 'start', reason: 'Use the partial sample' });
        } else if (owner && prior.action === 'squad.result') {
          step = command('squad.enqueue', { tasks: [
            { key: 'sample', outcome: 'Sample the material.', authority: 'Decide what is available.', wakeOnDone: { note: 'Read the inventory' } },
            { key: 'cancelMe', outcome: 'Wait for interruption.', authority: 'Choose a duration.', dependsOn: ['sample'] },
          ] });
        } else if (!owner && prior?.action === 'squad.stop') {
          step = command('squad.result', { key: 'author' });
        } else if (!owner && (!prior || prior.action === 'squad.result')) {
          const task = [...raw.matchAll(/Task (author|inspect|dependent|sample|cancelMe):/g)].at(-1)?.[1];
          const report = { state: 'done', outcome: 'pass', evidence: ['Checked locally'] };
          if (task === 'author') {
            assert.ok(raw.includes('You decide: Select the material.'));
            report.summary = `Sample revision ${++squad.author}`;
            if (squad.author === 2) report.knowledge = [squad.fact];
          }
          else if (task === 'inspect') {
            report.outcome = ++squad.verifier === 1 ? 'fail' : 'pass';
            report.summary = squad.verifier === 1 ? 'Fix the color' : 'Color fixed';
          } else if (task === 'dependent') {
            if (!prior && squad.dependent === 0) step = command('squad.stop');
            else if (++squad.dependent === 1) step = ['report.send', { state: 'needs-decision', summary: 'Missing color', question: 'Choose a color' }];
            else {
              assert.ok(raw.includes(squad.decision));
              report.summary = 'Blue selected';
            }
          } else if (task === 'sample') {
            report.outcome = 'partial';
            report.summary = 'Only one sample available';
          } else if (task === 'cancelMe') {
            assert.ok(squad.needsChoice);
            squad.running = true;
            res.writeHead(200, { 'content-type': 'text/event-stream' }).flushHeaders();
            res.on('close', () => { squad.interrupted = true; });
            return;
          } else assert.fail(JSON.stringify(last).slice(-2000));
          step ??= ['report.send', report];
        }
      }
      let delta = { role: 'assistant', content: 'Local study complete' };
      if (step) {
        squad.calls.push(step[0]);
        delta = callTool(request, step[0] === 'report.send' ? 'openchamber_report' : 'openchamber', ...step);
      }
      const choices = [{ index: 0, delta, finish_reason: step ? 'tool_calls' : 'stop' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const usage = { prompt_tokens: 21, completion_tokens: 8, total_tokens: 29 };
      res.end(`data: ${JSON.stringify({ id: 'chatcmpl-squad', object: 'chat.completion.chunk', created: 1, model: 'local', choices, usage })}\n\ndata: [DONE]\n\n`);
      return;
    }
    if (process.env.CHAT_WAIT && [wake.start, wake.work, wake.run].some(text => raw.includes(text))) {
      const last = request.messages.at(-1);
      const worker = raw.includes(wake.work) && !raw.includes(wake.start);
      const tools = request.tools?.map(item => item.function) ?? [];
      let step;
      if (tools.length && !request.messages[0]?.content.startsWith('You name conversations')) {
        const prior = last.role === 'tool' && readReply(last);
        if (worker) {
          if (!prior) {
            wake.reports = (wake.reports ?? 0) + 1;
            step = ['report.send', { state: 'done', summary: wake.report }];
          }
          else assert.equal(prior.ok, true, last.content);
        } else if (raw.includes(wake.start)) {
          if (prior) {
            const [action,, expected = true] = wake.calls.at(-1);
            console.log('Wake tool:', action, prior.ok, prior.error?.message ?? '');
            assert.equal(prior.ok, expected, last.content);
            assert.equal(prior.action, action, last.content);
            wake.results.push(prior);
            if (action === 'wait.start') {
              if (prior.data.waiting.source === 'alarm') wake.alarm = prior.data.waiting.waitId;
              else if (prior.data.waiting.source === 'script') {
                if (!wake.abortScript) wake.abortScript = prior.data.waiting.waitId;
                else if (!wake.script) wake.script = prior.data.waiting.waitId;
                else wake.longScript = prior.data.waiting.waitId;
              }
              else if (!wake.cancel) wake.cancel = prior.data.waiting.waitId;
              else wake.timer = prior.data.waiting.waitId;
            }
            if (action === 'schedule.create') wake.task = prior.data.task.id;
            if (action === 'watch.start') wake.watch = prior.data.watchId;
            if (action === 'session.create') wake.child = prior.data.sessionId;
          }
          if (raw.includes(wake.review)) {
            const review = [['watch.read', { watchId: wake.watch }], ['watch.stop', { watchId: wake.watch }],
              ['wait.stop', { waitId: wake.longScript }], ['wait.list'], ['schedule.list'], ['schedule.delete', { taskId: wake.task }]];
            step = review[wake.results.length - wakeSteps().length];
          } else step = wakeSteps()[wake.results.length];
          if (step) wake.calls.push(step);
        }
      }
      let delta = { role: 'assistant', content: 'Timing complete' };
      if (step) {
        const name = worker ? 'openchamber_report' : step[0].startsWith('schedule.') ? 'openchamber_schedule' : 'openchamber';
        delta = callTool(request, name, ...step);
      }
      const choices = [{ index: 0, delta, finish_reason: step ? 'tool_calls' : 'stop' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ id: 'chatcmpl-wait', model: 'local', choices })}\n\ndata: [DONE]\n\n`);
      return;
    }
    if (process.env.CHAT_TEAM && [team.prompt, team.work, team.summary, team.check, team.unrelated].some(text => raw.includes(text))) {
      const tools = request.tools?.map(item => item.function.name) ?? [];
      const last = request.messages.at(-1);
      const worker = raw.includes(team.work) && !raw.includes(team.prompt) && !raw.includes(team.check);
      const previous = last.role === 'tool' ? JSON.stringify(readReply(last)) : undefined;
      const unrelated = raw.includes(team.unrelated);
      if (previous && unrelated) team.refusal = previous;
      else if (previous) {
        team.results.push(previous);
        if (previous.includes('"ok":false')) team.failure = previous;
      }
      let action;
      let parameters;
      const title = request.messages[0]?.content.startsWith('You name conversations');
      if (!title && tools.length && !team.compacting) {
        if (worker) {
          if (!previous) {
            action = 'report.send';
            parameters = { state: 'done', summary: team.summary };
          }
        } else if (unrelated && raw.includes(team.followup)) {
          team.followed = true;
        } else if (unrelated || raw.includes(team.check)) {
          if (!previous) action = 'lead.decisions';
          else if (checkBoard && !unrelated && JSON.parse(previous).action === 'lead.decisions') action = 'lead.board';
        } else if (raw.includes(team.summary)) {
          if (!previous) {
            team.notices++;
            action = 'lead.team';
          } else if (checkBoard && JSON.parse(previous).action === 'lead.team') {
            team.workerId = JSON.parse(previous).data.members[0].sessionId;
            action = 'lead.board';
          } else if (checkBoard && JSON.parse(previous).action === 'lead.board' && !previous.includes('Marked as judged')) {
            const { data } = JSON.parse(previous);
            assert.ok(previous.includes(team.summary), previous);
            action = 'lead.board';
            parameters = data.item ? { judged: [team.workerId] } : { item: team.workerId };
          } else if (previous.includes('lead.team') || checkBoard && previous.includes('Marked as judged')) {
            action = 'lead.publish';
            parameters = { text: team.reply };
          } else if (previous.includes('lead.publish') && previous.includes('_published_')) {
            action = 'lead.publish';
          }
        } else if (!previous) {
          action = 'lead.decisions';
          parameters = { topic: 'Plan', decision: team.decision, reason: 'Local review' };
        } else if (previous.includes('lead.decisions')) {
          action = 'session.send';
          parameters = { sessionId: team.unrelatedId, prompt: team.followup };
        } else if (!scheduled && previous.includes('session.send')) {
          action = 'session.create';
          parameters = { outcome: team.work, authority: 'Choose the order', ownWork: true, title: 'Local worker', model: 'fixture/local', agent: 'build' };
        }
      }
      const final = previous?.includes('lead.publish') && previous.includes('pending');
      let delta = { role: 'assistant', content: title ? 'Local delegation' : team.compacting ? team.recap : final ? team.final : 'Complete' };
      if (action) {
        if (!worker) assert.ok(!tools.includes('openchamber_report'));
        if (!unrelated) team.issued.push(action);
        delta = callTool(request, action === 'report.send' ? 'openchamber_report' : 'openchamber', action, parameters);
      }
      const choices = [{ index: 0, delta, finish_reason: action ? 'tool_calls' : 'stop' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ id: 'chatcmpl-team', object: 'chat.completion.chunk', created: 1, model: 'local', choices })}\n\ndata: [DONE]\n\n`);
      return;
    }
    const branch = branches.find(turn => raw.includes(turn.prompt));
    if (branch) {
      branchCalls.push({ prompt: branch.prompt, model: request.model, first: raw.includes(cases[1].answer), later: raw.includes(editedReply) });
      const choices = [{ index: 0, delta: { role: 'assistant', content: branch.answer }, finish_reason: 'stop' }];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ id: 'chatcmpl-branch', model: request.model, choices })}\n\ndata: [DONE]\n\n`);
      return;
    }
    if (raw.includes(continued) || raw.includes(stopPrompt) || raw.includes(edited)) {
      const done = raw.includes(continued) || raw.includes(edited);
      if (raw.includes(edited)) assert.ok(!raw.includes(stopPrompt) && !raw.includes(unfinished));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = { role: 'assistant', content: raw.includes(continued) ? nextReply : done ? editedReply : `${unfinished}\n\n` };
      const choices = [{ index: 0, delta, finish_reason: done ? 'stop' : null }];
      if (!done) res.once('close', interrupted.resolve);
      res.write(`data: ${JSON.stringify({ id: 'chatcmpl-stop', model: 'local', choices })}\n\n`);
      if (done) res.end('data: [DONE]\n\n');
      return;
    }
    if (raw.includes(commandMarker)) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ id: 'command', model: 'local', choices: [{ index: 0, delta: { role: 'assistant', content: commandReply }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
      return;
    }
    const title = request.messages[0]?.content.startsWith('You name conversations');
    const plan = plans.find(p => raw.includes(p.prompt));
    if (plan) {
      const call = !title && !request.messages.some(m => m.role === 'tool');
      const delta = call ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${randomUUID()}`, type: 'function',
        function: { name: 'todowrite', arguments: JSON.stringify({ todos: [{ content: plan.content, status: 'pending', priority: 'high' }] }) } }] }
        : { role: 'assistant', content: title ? plan.title : plan.answer };
      const chunk = { id: 'chatcmpl-plan', object: 'chat.completion.chunk', created: 1, model: 'local',
        choices: [{ index: 0, delta, finish_reason: call ? 'tool_calls' : 'stop' }] };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
      return;
    }
    const index = cases.findIndex(test => raw.includes(test.prompt));
    const phase = raw.includes(queued) ? 'queued' : raw.includes(busy) ? 'busy' : 'initial';
    calls.push({ model: request.model, index, title, phase, discarded: raw.includes(discarded),
      attached: raw.includes(attachment.buffer.toString()) });
    if (!title && phase === 'busy') await hold;
    const test = cases[index] ?? cases[0];
    const answer = phase === 'busy' ? released : phase === 'queued' ? delivered : test.answer;
    const result = { id: 'chatcmpl-fixture', object: 'chat.completion.chunk', created: 1, model: 'local',
      choices: [{ index: 0, delta: { role: 'assistant', content: title ? test.title : answer }, finish_reason: 'stop' }] };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!title && index === 0 && phase === 'initial') {
      res.write(`data: ${JSON.stringify({ ...result, choices: [{ index: 0,
        delta: { role: 'assistant', content: `${firstBlock}\n\n` }, finish_reason: null }] })}\n\n`);
      await resume.promise;
      result.choices[0].delta = { content: lastBlock };
    }
    res.end(`data: ${JSON.stringify(result)}\n\ndata: [DONE]\n\n`);
  };
  const model = createServer((req, res) => {
    respond(req, res).catch(error => {
      fixtureFailure ??= error;
      console.error('Fixture request failed', error);
      if (!res.headersSent) res.writeHead(400);
      res.end();
    });
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  cleanup.push(() => { model.closeAllConnections(); model.close(); });
  const checkProvider = () => { if (fixtureFailure) throw fixtureFailure; };
  return { phoneAlerts, phones, model, checkProvider };
}
