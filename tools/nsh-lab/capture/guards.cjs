'use strict';
const assert=require('node:assert/strict'),http=require('node:http'),{once}=require('node:events');
const fs=require('node:fs'),{spawnSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {serve}=require('./server.cjs'),{browser}=require('./browser.cjs');
const hash=x=>createHash('sha256').update(x).digest('hex');
const {state,script}=require('./paths.cjs');
const record=require('node:path').resolve(process.argv[2], 'state.json');
process.chdir(state);
require('./seal.cjs').verifySite('site',false);
async function test(){
  require('./network.cjs').requireLoopback();
  let hits=0;
  const canary=http.createServer((req,res)=>{hits++;res.end()});
  canary.listen(0,'127.0.0.1');await once(canary,'listening');
  const dest='http://127.0.0.1:'+canary.address().port+'/blocked';
  const tmp=fs.mkdtempSync('/dev/shm/guards-'),s=await serve();
  const proof={};
  try{
    const rejected=(...args)=>{
      const r=spawnSync(process.execPath,[__dirname+'/cli.cjs',...args],{encoding:'utf8',timeout:10000});
      assert.equal(r.status,2);
      assert.ok(!fs.existsSync(tmp+'/bad'));
    };
    rejected('record',tmp+'/bad','focus-search,synthetic-unapproved');
    const pack=JSON.parse(fs.readFileSync(record));
    const original=hash(fs.readFileSync(record));
    pack.states[0].state.store.useUIStore.extra='synthetic-unapproved';
    const text=JSON.stringify(pack);
    fs.writeFileSync(tmp+'/state.json',text);
    rejected('replay',tmp,original,tmp+'/bad');
    rejected('replay',tmp,hash(text),tmp+'/bad');
    proof.unapprovedInput=proof.changedBytes=proof.selfHashedRecord='rejected';
    for(const [k,options] of [['/api/session',{headers:{cookie:'fixture=1'}}],['/api/session',{headers:{authorization:'synthetic'}}],['/api/unknown',{}],['/api/session',{method:'POST'}]]){
      const response=await fetch(s.origin+k,options);assert.equal(response.status,403);
    }
    assert.equal(s.responses.length,0);
    proof.serverDenied=s.denied();
    await browser(s.origin,async({send,evaluate,until,pause,stats})=>{
      await send('Page.addScriptToEvaluateOnNewDocument',{source:script('semantics.js')+'\n'+script('page.js')});
      await send('Page.navigate',{url:s.origin+'/?session=ses_replay0001'});
      await until(`!!window.lab&&!!document.querySelector('[data-session-search-input] input')`);
      const csp=await evaluate(`fetch('${dest}').then(()=>false,()=>true)`);
      assert.ok(csp);
      const refused=await evaluate(`(()=>{const n=document.querySelector('[data-session-search-input] input');n.value='synthetic-unapproved';n.dispatchEvent(new Event('input',{bubbles:true}));return captureKit.state('search')===null})()`);
      assert.ok(refused);
      proof.foreignText='aborted before snapshot';
      const result=await send('Page.navigate',{url:dest});
      await pause(200);assert.ok(result.errorText&&stats().blocked>0);
      proof.navigationBlocked=stats().blocked;proof.crossOriginFetchBlocked=csp;
    });
    assert.equal(hits,0);proof.canaryRequests=hits;
    console.log(JSON.stringify(proof,null,2));
  }finally{
    s.close();canary.closeAllConnections();canary.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
test().catch(e=>{console.error(e.name,e.stack.split('\n').find(x=>x.includes('guards.cjs:')));process.exitCode=1});
