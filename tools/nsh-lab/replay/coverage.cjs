'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {SHA,tree,root}=require('./engine.cjs');
// Each entry names a path with an observed behavior, not a dependency closure.
const declared={
  draft:[
    'packages/nsh/src/chat/live-drafts.ts',
    'packages/ui/src/components/chat/composer/state/useComposerDraft.ts',
    'packages/ui/src/components/chat/composer/state/composerText.ts',
    'packages/ui/src/lib/chatDraftPersistence.ts',
  ],
  reconnect:[
    'packages/nsh/src/app/composer/live-forms.ts',
    'packages/ui/src/lib/opencode/events.ts',
    'packages/ui/src/sync/scoped-blocking-requests.ts',
    'packages/ui/src/sync/directory-recovery-snapshots.ts',
    'packages/ui/src/sync/event-reducer.ts',
  ],
  queue:[
    'packages/ui/src/components/chat/composer/input/useComposerSendActions.ts',
    'packages/ui/src/stores/messageQueueStore.ts',
    'packages/web/server/lib/message-queue/routes.ts',
    'packages/web/server/lib/message-queue/runtime.ts',
  ],
  activity:[
    'packages/nsh/src/state/sync-bridge.ts',
    'packages/ui/src/lib/opencode/events.ts',
    'packages/ui/src/sync/directory-recovery-snapshots.ts',
    'packages/ui/src/sync/event-reducer.ts',
  ]
};
// Keep variable-width edits inside a single reviewed expression. Everything
// outside the slots must be byte-identical, including the rest of the line.
const rules=[
  ['live-drafts.ts','timers.set(session, setTimeout(() => persist(session), ','500','));','number'],
  ['useComposerDraft.ts','const PERSIST_DEBOUNCE_MS = ','500',';','number'],
  ['composerText.ts','text = ','next',';'],
  ['chatDraftPersistence.ts','? { text: ','persisted.text',', confirmedMentions: new Set(persisted.confirmedMentions) }'],
  ['live-forms.ts','if (created) next.push(','created',');'],
  ['events.ts','return [{ type: "form.created", properties: { form: ','event.data.form',' } }]'],
  ['scoped-blocking-requests.ts','result.push(','entry',')'],
  ['directory-recovery-snapshots.ts','group.push(','request',')'],
  ['event-reducer.ts','next.splice(result.index, 0, ','form',')'],
  ['useComposerSendActions.ts','void ','handleQueueMessage()',';'],
  ['messageQueueStore.ts','return ','message ?? null',';'],
  ['routes.ts','res.json(await runtime.take(req.params.sessionId, ','req.params.itemId','));'],
  ['runtime.ts','revision += ','1',';','number'],
  ['sync-bridge.ts','const streaming = ','streamingNow().has(row.id)',';'],
];
function checkedDelta(file,base,candidate){
  const [rule]=rules.filter(r=>file.endsWith('/'+r[0]));
  if(!rule)return null;
  const [,before,token,after,kind]=rule;
  const marker=before+token+after;
  const at=base.indexOf(marker);
  if(at<0||base.lastIndexOf(marker)!==at)return null;
  const start=at+before.length;
  const prefix=base.slice(0,start),suffix=base.slice(start+token.length);
  if(!candidate.startsWith(prefix)||!candidate.endsWith(suffix))return null;
  const edit=candidate.slice(start,candidate.length-suffix.length);
  // No new branches, statements, comments or line breaks inside a slot.
  if(kind==='number'){
    if(!/^[ \t]*\d+(?:[ \t]*[+*-][ \t]*\d+)*[ \t]*$/.test(edit))return null;
  }else if(edit.trim()!==token&&edit.trim()!==`(${token})`)return null;
  if(/[\r\n\u2028\u2029]/.test(edit))return null;
  return {line:prefix.split('\n').length,start,end:start+token.length,kind:kind||'parentheses'};
}
function coverage(result,inputs){
  const paths=new Set(),decisions={};
  const declaredChanges=process.env.NSH_LAB_CHANGED_PATHS;
  if(!declaredChanges)return {receipt:null,decisions:{status:'unknown-delta'}};
  const raw=JSON.parse(fs.readFileSync(declaredChanges,'utf8'));
  if(!path.isAbsolute(declaredChanges)||!Array.isArray(raw)||!raw.every(p=>p===String(p)&&p.length&&!path.isAbsolute(p)&&!p.split('/').some(k=>['','..','.'].includes(k))))throw Error('Invalid changed paths');
  const changes=new Set(raw);
  const baseRoot=process.env.NSH_LAB_BASE_SOURCE||require('./engine.cjs').base;
  const pinned=require('./covered-base.json');
  for(const [name,entries] of Object.entries(declared)){
    if(!result[name]?.checkpoints)throw Error(`Missing ${name} checkpoints`);
    for(const file of entries){
      if(!Object.hasOwn(inputs.files,file))throw Error(`Unloaded coverage claim: ${file}`);
      if(Object.hasOwn(decisions,file)||!changes.has(file))continue;
      const reject=reason=>{decisions[file]={reason}};
      if(!baseRoot||![tree,tree.slice(0,8)].includes(inputs.base)) {reject('unknown-base');continue}
      const src=path.join(root,file),ref=path.join(baseRoot,file);
      if(!fs.existsSync(ref)||!fs.lstatSync(src).isFile()||!fs.lstatSync(ref).isFile()||
        ((fs.statSync(src).mode^fs.statSync(ref).mode)&0o111)){reject('file-kind-or-mode');continue}
      const base=fs.readFileSync(ref),candidate=fs.readFileSync(src);
      if(SHA(base)!==pinned[file]||SHA(candidate)!==inputs.files[file]){reject('input-mismatch');continue}
      if(candidate.equals(base))continue;
      const slot=checkedDelta(file,base.toString(),candidate.toString());
      if(!slot){reject('outside-reviewed-expression');continue}
      paths.add(file);
      decisions[file]={scenario:name,slot};
    }
  }
  for(const file of changes)if(!Object.hasOwn(decisions,file))Object.defineProperty(decisions,file,{value:{reason:'no-checked-delta'},enumerable:true});
  return {receipt:{schema:1,candidate:inputs.candidate,scope:'replay-draft-forms-queue-activity',paths:[...paths].sort()},decisions};
}
module.exports={coverage,declared,checkedDelta};
