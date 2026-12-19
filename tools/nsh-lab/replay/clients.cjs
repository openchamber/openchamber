'use strict';
const {clock,dep,fork,realm,ui,nsh,missing,drain} = require('./engine.cjs');
const {target,directory,sessionId,config,createQueue,diskQueue} = require('./queue.cjs');
const assert = require('node:assert/strict');
const React=dep('react');
let dom;
function mount(component) {
  if (!dom) {
    const {Window}=dep('happy-dom');
    dom=new Window({url:'http://127.0.0.1/',settings:{disableJavaScriptEvaluation:true,disableJavaScriptFileLoading:true,disableCSSFileLoading:true}});
    global.window=dom;global.document=dom.document;global.IS_REACT_ACT_ENVIRONMENT=true;
  }
  const root=dep('react-dom/client').createRoot(dom.document.createElement('div'));
  const render=()=>{React.act(()=>{root.render(React.createElement(component))})};
  render();
  return {render,unmount:()=>{React.act(()=>{root.unmount()})}};
}
function ports(storage) {
  const signal=value=>{
    const read=()=>value;
    read.set=next=>{value=next}; read.update=fn=>{value=fn(value)};
    return read;
  };
  // Scope and session tree remain fixed for the form replay. Derived collections read on demand.
  const runtime={getRuntimeKey:()=>target.runtimeKey,isTransientRuntimeKey:()=>false,captureRuntimeInstance:()=>()=>true};
  return {
    nsh:{signal,untracked:fn=>fn(),effect:fn=>fn(),cleanup:()=>{},computed:fn=>fn},
    '@/lib/runtime-switch':runtime,'../../state/runtime-switch':runtime,
    '@/sync/input-store':{useInputStore:fn=>fn({pendingComposerRestore:null})},
    '@/lib/btw':{isBtwPendingComposerKey:()=>false},
    '../linkedReferenceDrafts':{},'@/sync/performance-diagnostics':{countSyncPersistenceSerialization:()=>{}},
    '@/stores/utils/safeStorage':{getDeferredSafeStorage:()=>storage,createDeferredSafeJSONStorage:()=>({
      getItem:k=>JSON.parse(storage.getItem(k)),setItem:(k,v)=>storage.setItem(k,JSON.stringify(v)),removeItem:storage.removeItem
    })},
  };
}
const composer=ui+'components/chat/composer/';
function client(side,time=clock()) {
  const storage=fork(),bindings=ports(storage);
  const load=realm(time,bindings);
  const snapshot=load(ui+'lib/chatDraftPersistence.ts');
  const read=()=>snapshot.readChatDraft(target);
  const native=side==='nsh';
  let view,live,text,controls,mentions,pending;
  function boot() {
    if (native) {
      live=load(nsh+'chat/live-drafts.ts').createLiveDrafts();
      live.bind(sessionId,target);
    } else {
      const saved=read();
      text=load(composer+'state/composerText.ts').createComposerText(saved.text);
      mentions={current:saved.confirmedMentions};
      const {useComposerDraft}=load(composer+'state/useComposerDraft.ts');
      view=mount(()=>{
        controls=useComposerDraft({text,setMessage:text.set,confirmedMentionsRef:mentions,identity:target,
          initialDraft:{text:saved.text,identity:target},selectAttachmentsOnIdentityChange:false});
        return null;
      });
    }
  }
  boot();
  const current=()=>native?live.draft(sessionId):{text:text.get(),confirmedMentions:mentions.current};
  function edit(value,entries=[]) {
    if(native) live.edit(sessionId,value,[],entries);
    else {mentions.current=new Set(entries);text.set(value)}
  }
  function step(e) {
    switch(e.op) {
      case 'edit':edit(e.text,e.mentions);break;
      case 'flush':if(native) live.flush(sessionId);else window.dispatchEvent(new window.Event('pagehide'));break;
      case 'send':{
        assert.ok(!pending && current().text);
        const message=current();
        if(native) pending={message,token:live.sent(sessionId)};
        else {pending={message};controls.clearDraft(target,message.text)}
        break;
      }
      case 'fail':
        assert.ok(pending);
        if(native) live.failed(sessionId,pending.message,'simulated refusal',pending.token);
        else controls.restoreDraft(target,pending.message.text,pending.message.confirmedMentions);
        pending=null;break;
      case 'delete':snapshot.clearChatDraft(target,true);break;
      case 'tick':break;
      default:throw Error(`Unknown draft action: ${e.op}`);
    }
  }
  return {time,step,edit,current,storage,bindings,load,get live(){return live},get text(){return text},
    state(){
      const saved=read();
      return {text:current().text,saved:saved.text,mentions:[...saved.confirmedMentions].sort(),pending:Boolean(pending)};
    },
    close(){view?.unmount()}
  };
}
async function queueClient(side,realDir) {
  const c=client(side);
  let phase='idle',choice='queue',action=null,model=config.modelID,send,host;
  const broadcasts=[];
  const opt={time:c.time,broadcast:e=>broadcasts.push(structuredClone(e))};
  const server=realDir?await diskQueue(realDir,opt):createQueue(opt);
  const requests=[];
  Object.assign(c.bindings,{
    '@/components/connection/connectionRecovery':{isChatActionUnavailable:()=>false},
    '../submit/slashCommands':{planLocalSlashCommand:()=>null},'../submit/guestCommands':{routeGuestSlashCommand:()=>null},
    './useInputHistoryStore':{createInputHistoryIdentity:()=>null,createInputHistorySubmission:()=>null},
    '@/sync/attachment-files':{},'@/lib/persistence':{},'@/lib/desktop':{isVSCodeRuntime:()=>false},
    '@/lib/locations/location':{upstreamKeyOf:()=> 'host',upstreamRootDirectory:()=>directory},
    '@/lib/messages/contextParts':{contextPartMetadataSchema:dep('zod').z.never()},
    '@/lib/runtime-fetch':{runtimeFetch:async(url,init)=>{
      requests.push({url,method:init?.method||'GET',body:init?.body?JSON.parse(init.body):null});
      return server.request(url,init);
    }}
  });
  let view;
  const queue=c.load(ui+'stores/messageQueueStore.ts');
  if (side==='react') {
    const {useComposerSendActions}=c.load(composer+'input/useComposerSendActions.ts');
    view=mount(()=>{
      send=useComposerSendActions({
        inlineContext:{isMobileCommentOpen:()=>false},language:{guestCommands:[]},editorState:{},
        sendAvailability:{getCurrentInputSnapshot:()=>({hasContent:!!c.text.get(),message:c.text.get()})},
        sendHandlers:{handleSubmitRef:{current:o=>{action=o?.delivery||'send'}}},
        sessionScope:{inputMode:'normal',currentSessionId:sessionId},sessionLifecycle:{currentSessionPhase:phase},
        queueState:{followUpBehavior:choice},queueActions:{handleQueueMessage:()=>{action='queue'}},
        draftText:{composerText:c.text}
      }).handlePrimaryAction;
      return null;
    });
  } else {
    const {primary}=c.load(nsh+'app/composer/ComposerHost.tsx');
    // Product code decides between sending and queueing. What either starts is the store call below.
    Object.assign(c.bindings,{
      './dismiss-waiting':{},'./prompt-commands':{promptCommandOf:()=>null},'./unconfirmed-sends':{},
      './session-prompt':{createSessionPrompt:()=>({prompt:()=>{action='send'}})}
    });
    const {createFollowUpSend}=c.load(nsh+'app/composer/follow-up-send.ts');
    const followUp=createFollowUpSend({
      drafts:c.live,isShell:()=>false,working:()=>phase!=='idle',pageWaiting:()=>false,asking:()=>false,
      queue:{origin:()=>null,rest:()=>[],followUp:()=>choice,enqueue:()=>{action='queue';return true}}
    });
    const no=()=>false,none=()=>null;
    host=primary({props:{sessionId},choices:{modelReady:()=>true},drafts:c.live,key:()=>sessionId,followUp,
      btwOn:no,btwActive:no,sessionFolder:{holdsSend:no},chatActionUnavailable:no,isFirstSendPending:no,
      sessionCommandOf:none,composerMode:()=>'normal',IS_MOBILE:false,parseSlashCommand:none,guestRouteFor:none});
  }
  const store=()=>queue.useMessageQueueStore.getState();
  const items=()=>store().getQueueForTarget(target);
  return {time:c.time,requests,broadcasts,async step(e) {
    action=null;
    switch(e.op) {
      case 'edit':React.act(()=>{c.edit(e.text)});break;
      case 'phase':phase=e.value;view?.render();break;
      case 'model':model=e.value;break;
      case 'preference':choice=e.value;view?.render();break;
      case 'primary':{
        assert.ok(c.current().text);
        if(send) send();
        else if(host.disabled()||!host.send(c.current(),{direct:false})) action='blocked';
        if(action==='queue'){
          const content=c.current().text;
          await store().addToQueue(target,{content,sendConfig:{...config,modelID:model}});
        }
        if(action && action!=='blocked') React.act(()=>{c.edit('')});
        break;
      }
      case 'stale':queue.applyMessageQueueUpdatedEvent(broadcasts[e.index],target.runtimeKey);break;
      case 'pop':if(items().length){
        const item=await store().popToInput(target,items()[0].id);
        React.act(()=>{c.edit(item.content)});
      }break;
      case 'tick':break;
      default:throw Error(`Unknown queue action ${e.op}`);
    }
    await server.runtime.flush();
  },state:()=>({action,text:c.current().text,items:items().map(({content,sendConfig})=>({content,sendConfig}))}),
  async close(){view?.unmount();c.close();await server.close()}};
}

function forms(side) {
  const time=clock(),bindings=ports(fork()),load=realm(time,bindings);
  const sessions=[{id:sessionId},{id:'ses_child',parentID:sessionId}];
  const calls=[];
  const request=()=>new Promise((resolve,reject)=>calls.push({resolve,reject}));
  let stream,read,receive;
  const warnings=[];
  Object.assign(bindings,{
    console:{...console,warn:(msg,err)=>{if(err?.message!=='fixture 503') throw err||Error(msg);warnings.push(err.message)}},
    '@/lib/sessionOperatorChild':{},'@/lib/sessionWorkflowMetadata':{},
    './prompts-in-flight':{},'@/lib/opencode/model':{},'@/lib/opencode/projection':{},'@/lib/opencode/toolContentShells':{},
    './session-cache':{},'./debug':{},'./session-event-freshness':{},'./optimistic':{},'./message-ordering':{},
    './projection':{},'./background-image':{},'./background-shell':{}
  });
  const scope=load(ui+'sync/scoped-blocking-requests.ts');
  if (side==='react') {
    const state={form:{}},store={getState:()=>state};
    const {applyDirectoryEvent}=load(ui+'sync/event-reducer.ts');
    const {recordDirectoryRecoveryEvent,readDirectoryFormSnapshot}=load(ui+'sync/directory-recovery-snapshots.ts');
    function recover(){
      readDirectoryFormSnapshot(store,request).then(snapshot=>{state.form=snapshot},err=>warnings.push(err.message));
    }
    stream={onReconnect:recover,onEvents:(_,events)=>{
      for (const event of events){recordDirectoryRecoveryEvent(store,event);applyDirectoryEvent(state,event)}
    }};
    recover();
    read=()=>scope.collectScopedBlockingRequests(scope.computeSubtreeIds(sessions,sessionId),state.form,[]);
  } else {
    const original=bindings.nsh.computed;
    let first=true;
    bindings.nsh.computed=fn=>{
      if(!first) return original(fn);
      first=false; const owner=fn();return ()=>owner;
    };
    Object.assign(bindings,{
      '../../lib/i18n/ui-translate':{},'@/components/chat/formDrafts':{},'@/sync/form-request-error':{},
      '@/sync/selection-store':{},'../../lib/i18n':{},'@/lib/sessionBtwMetadata':{isBtwSession:()=>false},
      '../../ported/components/session/sidebar/nativeSidebarLists':{sessionOfNativeRow:r=>r},
      '../../sources/desktop-data':{sessions:()=>({items:sessions})},
      '../../state/bind':{memo:fn=>fn,select:s=>s.getState},'../connection/action-availability':{chatActionUnavailable:()=>false},
      '@/lib/opencode/websearch':{},'@/sync/request-reveal':{},
      '@/lib/opencode/client':{opencodeClient:{getScopedSdkClient:()=>({}),listPendingForms:request,listPendingPermissions:async()=>[]}},
      '@/sync/event-pipeline':{createEventPipeline:s=>{stream=s;return {cleanup(){}}}}
    });
    const {liveForms}=load(nsh+'app/composer/live-forms.ts');
    const {dock}=liveForms(()=>sessionId,()=>directory,missing('reply'),{});
    read=()=>dock.forms;
  }
  const {routeWireEvent}=load(ui+'lib/opencode/events.ts');
  receive=event=>{
    const routed=routeWireEvent(event);
    assert.equal(routed.length,1,'Expected a wire form event');
    stream.onEvents(routed[0].directory,[routed[0].event]);
  };
  return {time,async step(e) {
    switch(e.op) {
      case 'reconnect':stream.onReconnect();break;
      case 'reply':case 'error':{
        const call=calls.find(c=>!c.done);
        if(!call && e.retry) break;
        assert.ok(call,`${side}: no outstanding form read at ${e.at}`);
        call.done=true;
        if(e.op==='error')call.reject(Error('fixture 503'));else call.resolve(e.forms);
        break;
      }
      case 'event':receive(e.event);break;
      case 'tick':break;
      default:throw Error(`Unknown form action ${e.op}`);
    }
    await drain();
  },state:()=>({forms:read().map(({id,sessionID,title})=>({id,sessionID,title}))}),
  warnings,close(){assert.ok(calls.every(c=>c.done),`${side} still has unresolved requests`)}};
}
module.exports={client,queueClient,forms,ports};
