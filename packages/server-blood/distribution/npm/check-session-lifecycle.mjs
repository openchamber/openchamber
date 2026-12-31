import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
const root = resolve(process.argv[2]);
const load = name => import(pathToFileURL(join(root, 'lib', name + '.js')));
const sessions = name => load('openchamber-sessions/' + name);
const { buildLinkEntry, buildLinkPatch, createSessionLinker } = await sessions('session-link');
const { createExtensionSessionLinks } = await sessions('extension-session-links');
const { createSessionArchive, registerArchivedSessionDeleteRoute } = await sessions('session-archive');
const { createSessionWorktreeMover } = await sessions('worktree-move');
const { createChatDirectoryCleanupRuntime } = await load('chat-directories/runtime');
const { registerSessionKnowledgeRoutes } = await load('session-knowledge/routes');
const trace = [];
let metadata;
let calls = 0;
for (const url of ['https://github.com/x/y/pull/42#c', 'https://github.com/x/y/discussions/23', 'https://gitlab.com/x/y/-/issues/42', 'https://a.com/issue/4#frag', 'https://tracker.org/demo', 'not an address']) {
  const link = {url, kind:'issue', title:'  title  '};
  const result = buildLinkEntry(link, 12, {matchTrackerUrl: value => {
    calls++;
    return value.includes('tracker.org') ? {provider:'linear', identifier:'abc-4', instance:'alpha'} : null;
  }});
  trace.push(result);
  if (!result.entry) continue;
  const prior = metadata;
  metadata = buildLinkPatch(prior, result.entry);
  assert.equal(metadata.openchamber.linked_issues.at(-1), result.entry);
  if (prior) assert.equal(metadata.openchamber.linked_issues[0], prior.openchamber.linked_issues[0]);
  assert.equal(buildLinkPatch(metadata, result.entry), null);
}
trace.push(calls);
const linker = createSessionLinker({ now: () => 55, createError: (message,status) => Object.assign(new Error(message), {status}),
  updateMetadata: async (id, decide, options) => {
    const next = decide(metadata);
    if (next) metadata = next;
    trace.push([id,options,metadata]);
    return {changed: Boolean(next)};
  } });
trace.push(await linker.link({sessionId:'s',link:{title:'new',kind:'change',url:'https://github.com/x/y/pull/42'}}));
trace.push(await linker.unlink({sessionId:'s',target:{identifier:'#42'}}));
await assert.rejects(createExtensionSessionLinks({})('id', {}), /Invalid extension link operation/);
const store = new Map([['a',1],['b',null]]);
const archive = createSessionArchive({ store:{ entry: async id => store.get(id), getAll: async () => Object.fromEntries(store),
  forget: async ids => { for (const id of ids) store.delete(id); return {failedIds:[]}; } },
  openCode:{setArchived: async (id, flag) => { if (id === 'missing') throw {_tag:'SessionNotFoundError'}; trace.push([id,flag]); },
    stopShells:id=>trace.push(['stop',id]), remove: async ()=>'removed',readArchivedAt:async id => id === 'missing' ? undefined : 5},
  announce:(...args)=>trace.push(args) });
trace.push(await archive.archive(['a','missing'], 7), await archive.unarchive(['b']), await archive.archiveState('a'));
const gaps = new Array(3);
gaps[0] = 'first';
gaps[2] = 'last';
const batch = await archive.archive(gaps, 9);
assert.deepEqual(batch, {archived:[{id:'first',archivedAt:9},{id:'last',archivedAt:9}],failedIds:[]});
trace.push(batch);
trace.push(await archive.deleteIfArchivedBefore('a',5), await archive.deleteIfArchivedBefore('a',6), await archive.deleteIfArchivedBefore('missing',6));
let waiting = true;
const tree = {name:'new',branch:'branch',path:'/tree'};
const mover = createSessionWorktreeMover({ getBranches:async()=>({all:['master'],defaultBranches:{origin:'main'}}),
  resolvePrimaryWorktreeRoot:async()=>({root:'/project'}),createWorktree:async (dir, spec)=>{trace.push([dir,spec]);return tree;},
  waitForWorktreeReady:async()=>({setupStillRunning:waiting}),resolveStartDirectory:async()=>({directory:'/tree',fallback:null}),
  moveSession:async(...args)=>trace.push(args) });
const input = {sessionId:'s',directory:'/old',name:'new'};
await assert.rejects(mover.move({...input,carry:[' ']}), /carry/);
await assert.rejects(mover.move(input), /still running/);
waiting = false;
trace.push(await mover.move(input));
assert.equal(trace.filter(item => item[0] === '/project').length,1);
const temp = await mkdtemp(join(tmpdir(), 'session-cleanup-'));
const chat = join(temp, '2026-01-01', 'session-22-abc');
const owner = {};
let rows = [{id:'s',location:{directory:chat}}];
let resolveFork;
const runtime = createChatDirectoryCleanupRuntime({ roots:[temp],getOwner:()=>owner,
  createClient:()=>({session:{list:async()=>({data:rows,cursor:{}}),get:()=>new Promise(resolve=>{resolveFork=resolve;})}}) });
try {
  await mkdir(chat,{recursive:true});
  await writeFile(join(chat,'data'),'preserve');
  await runtime.onConnected();
  const fork = {type:'session.forked',properties:{sessionID:'f'}};
  const pending = runtime.processPayload(fork);
  assert.equal(runtime.processPayload(fork), pending);
  rows = [{id:'f',location:{directory:join(chat,'sub')}}];
  resolveFork(rows[0]);
  await pending;
  await runtime.processPayload({type:'session.deleted',properties:{sessionID:'s'}});
  assert.equal((await stat(chat)).isDirectory(), true);
  rows = [];
  await runtime.processPayload({type:'session.deleted',properties:{sessionID:'f'}});
  await assert.rejects(stat(chat), {code:'ENOENT'});
} finally { await runtime.stop(); await rm(temp,{recursive:true,force:true}); }
const express = createRequire(join(resolve(process.argv[3] ?? root),'package.json'))('express');
const app = express();
registerSessionKnowledgeRoutes(app, { sessionKnowledgeRuntime:{ sync:async (...args)=>{trace.push(args);return true;},setPin:async (...args)=>{trace.push(args);return {notes:[],plans:[]};} } });
registerArchivedSessionDeleteRoute(app, archive.deleteIfArchivedBefore, (res,err)=>res.status(err.statusCode).json({error:err.message}));
const server = app.listen(0,'127.0.0.1');
try {
  await once(server,'listening');
  for (const [path,body] of [['session-knowledge/sync',{directory:' /x ',sessionId:' s ',responseStyleInstruction:0}],['session-knowledge/pin',{directory:'/x',sessionId:'s',id:'n',kind:'note',pinned:false}],['openchamber/sessions/a/delete-if-archived',{archivedBefore:42}]]) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal(response.status,200);
    trace.push(await response.json());
  }
} finally { server.close(); }
console.log(createHash('sha256').update(JSON.stringify(trace)).digest('hex'));
