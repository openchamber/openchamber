'use strict';
const {clock,realm,ui,nsh,drain,fork}=require('./engine.cjs');
const {ports}=require('./clients.cjs');
const assert=require('node:assert/strict');
const directory='/fixture';
// Inputs at the two product boundaries: routed status on React, native live flags
// and transcript streaming on NSH. The expected active set is never an input.
const events=[
  {at:0,op:'snapshot',active:{ses_b:{type:'busy'}}},
  {at:1,op:'refresh'},
  {at:2,op:'live',id:'ses_b',busy:false},
  {at:2,op:'live',id:'ses_a',busy:false},
  {at:3,op:'stream',id:'ses_a',busy:true},
  {at:4,op:'stream',id:'ses_a',busy:false},
  {at:5,op:'live',id:'ses_a',busy:true},
  {at:6,op:'live',id:'ses_a',busy:true},
  {at:7,op:'live',id:'ses_b',busy:true},
  {at:8,op:'live',id:'ses_a',busy:false},
  {at:9,op:'live',id:'ses_b',busy:false},
];
function factory(side){
  const time=clock(),bindings=ports(fork()),load=realm(time,bindings);
  const state={session:[],session_status:{}};
  const store={getState:()=>state,setState:patch=>Object.assign(state,patch)};
  let step;
  if(side==='react'){
    Object.assign(bindings,{'@/lib/opencode/model':{},'@/lib/opencode/projection':{},'@/lib/opencode/toolContentShells':{},
      './session-cache':{},'./debug':{},'./session-event-freshness':{},'./optimistic':{},'./message-ordering':{},
      './projection':{},'./background-image':{},'./background-shell':{}});
    const {readDirectoryStatusSnapshot}=load(ui+'sync/directory-recovery-snapshots.ts');
    const {applyDirectoryEvent}=load(ui+'sync/event-reducer.ts');
    const {routeWireEvent}=load(ui+'lib/opencode/events.ts');
    step=async e=>{
      if(e.op==='snapshot')state.session_status=await readDirectoryStatusSnapshot(store,async()=>e.active);
      else if(e.op!=='refresh'){
        const [input]=routeWireEvent({type:'session.status',location:{directory},data:{sessionID:e.id,status:{type:e.busy?'busy':'idle'}}});
        applyDirectoryEvent(state,input.event);
      }
    };
  }else{
    const effects=[],live=new Map([['ses_a',true],['ses_b',true]]);
    const rows=['ses_a','ses_b'].map(id=>({id,title:id,created:1,updated:1,cost:0,directory,projectId:'project',busy:true}));
    // A stale native busy flag disagrees with the authoritative active snapshot.
    let resolve;
    const pending=new Promise(ok=>{resolve=ok});
    bindings.nsh.effect=fn=>{effects.push(fn);fn()};
    Object.assign(bindings,{
      '@/lib/opencode/client':{opencodeClient:{getSdkClient:()=>({}),getActiveSessionStatuses:()=>pending}},
      '@/sync/child-store':{ChildStoreManager:class{configure(){} ensureChild(){return store}}},
      '@/sync/session-message-loader':{SessionMessageLoader:class{}},'@/sync/sync-runtime-context':{},
      './hooks/use-hook':{provide(){},provideToEveryHook(){}},'./runtime-switch':bindings['@/lib/runtime-switch'],
      './connection-bridge':{streamReconnects:()=>false},'../chat/pending-prompts':{sendingSessions:()=>new Set()},
      '../chat/staged-reverts':{stagedReverts:()=>new Map()}
    });
    const {bridgeSync,setStreamingSession}=load(nsh+'state/sync-bridge.ts');
    bridgeSync({directory:()=>directory,sessions:()=>({entries:[{directory,items:rows}]}),
      live:()=>({items:[...live].map(([id,busy])=>({id,busy}))})});
    step=async e=>{
      if(e.op==='snapshot'){resolve(e.active);await drain();return}
      if(e.op==='stream')setStreamingSession(e.id,e.busy);
      if(e.op==='live')live.set(e.id,e.busy);
      for(const fn of effects)fn();
    };
  }
  return {time,step(e){
    assert.ok(['snapshot','refresh','stream','live'].includes(e.op));
    return step(e);
  },state:()=>({active:Object.keys(state.session_status).filter(id=>state.session_status[id].type==='busy').sort()}),close(){}};
}
function validate(result){
  assert.deepEqual(result.trace.map(row=>row.react.active),[
    ['ses_b'],['ses_b'],[],[],['ses_a'],[],['ses_a'],['ses_a'],['ses_a','ses_b'],['ses_b'],[]
  ]);
  assert.deepEqual(result.trace[0].nsh.active,['ses_b']);
  assert.deepEqual(result.trace[4].nsh.active,['ses_a']);
  assert.deepEqual(result.trace.at(-1).nsh.active,[]);
}
module.exports={events,factory,validate};
