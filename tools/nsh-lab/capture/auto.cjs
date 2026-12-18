'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {browser}=require('./browser.cjs'),{serve}=require('./server.cjs');
const {environment}=require('./environment.cjs');
const {script,approvals}=require('./paths.cjs');
const {treeDigest,verifySite}=require('./seal.cjs');
const site='site-auto', viewport={width:1440,height:900,scale:1};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const quote=JSON.stringify;
const targetId=/^components\/(?:[\w.-]+\/)*[\w.-]+\.tsx#[A-Z][\w$]*$/;
const name=/^[a-z][a-z0-9-]{0,47}$/;
const trustedDigest=/^[a-f0-9]{64}$/;
function read(file,max){
  const info=fs.lstatSync(file);
  assert.ok(info.isFile()&&info.size<=max,'Invalid artifact');
  return fs.readFileSync(file);
}
function write(file,value){
  const bytes=Buffer.isBuffer(value)?value:quote(value,null,2)+'\n';
  fs.writeFileSync(file,bytes,{flag:'wx'});
}
function css(value){
  assert.match(value,/^[\s\S]{1,200}$/,'Invalid selector');
  assert.doesNotMatch(value,/https?:|javascript:|password|secret|authorization|cookie|\/Users\/|\/home\//i,'Invalid selector');
}
function validate(scenes){
  assert.ok(Array.isArray(scenes)&&scenes.length>0&&scenes.length<=10,'Invalid scenes');
  for(const plan of scenes)assert.ok(Array.isArray(plan)&&plan.length>0&&plan.length<=50,'Invalid scene');
  const captures=new Set();
  const fields={focus:['selector'],click:['selector'],type:['text'],searchResponse:['text'],key:['key'],emit:[],capture:['id','target']};
  for(const step of scenes.flat()){
    assert.ok(step&&Object.hasOwn(fields,step.action)&&Object.keys(step).every(k=>k==='action'||fields[step.action].includes(k)),'Invalid step');
    if(['focus','click'].includes(step.action))css(step.selector);
    if(['type','searchResponse'].includes(step.action))assert.ok(['Blue','Red','Sky'].includes(step.text),'Use synthetic text');
    if(step.action==='key')assert.ok(['Escape','Settings'].includes(step.key),'Unsupported key');
    if(step.action==='capture'){
      assert.ok(name.test(step.id)&&!captures.has(step.id),'Invalid or duplicate capture ID');
      const keys=Object.keys(step.target??{});
      assert.ok(keys.length===1&&['component','selector'].includes(keys[0]),'Specify one target');
      if(keys[0]==='component')assert.ok(/^[A-Z][\w$]*$/.test(step.target.component)||targetId.test(step.target.component),'Invalid component name');
      else css(step.target.selector);
      captures.add(step.id);
    }
  }
  assert.ok(captures.size>0,'No captures');
}
function crop({x,y,width,height}){
  const left=Math.floor(x),top=Math.floor(y),right=Math.ceil(x+width),bottom=Math.ceil(y+height);
  assert.ok(left>=0&&top>=0&&right<=viewport.width&&bottom<=viewport.height&&right>left&&bottom>top,`Target lies outside viewport: ${quote({x,y,width,height})}`);
  return {x:left,y:top,width:right-left,height:bottom-top,scale:1};
}
function pixels(PNG,a,b){
  const first=PNG.sync.read(a),second=PNG.sync.read(b);
  assert.equal(first.width,second.width,'Different crop width');
  assert.equal(first.height,second.height,'Different crop height');
  let anyDelta=0,maxDelta=0,changed=0;
  for(let i=0;i<first.data.length;i+=4){
    const delta=Math.max(...[0,1,2].map(k=>Math.abs(first.data[i+k]-second.data[i+k])));
    if(delta)anyDelta++;
    if(delta>12)changed++;
    maxDelta=Math.max(delta,maxDelta);
  }
  return {anyDelta,maxDelta,changed,total:first.width*first.height};
}
async function readyFrame(b){
  await b.evaluate('document.fonts.ready.then(()=>autoCapture.settle())');
}
async function frame(b,PNG){
  const measurement=await b.evaluate('autoCapture.measure()');
  const clip=crop(measurement.rect);
  const screenshot=async()=>Buffer.from((await b.send('Page.captureScreenshot',{clip,format:'png'})).data,'base64');
  const png=await screenshot();
  await b.evaluate('window.undoCaptureHide=autoCapture.hide();true');
  let painted;
  try{painted=pixels(PNG,png,await screenshot()).changed}
  finally{await b.evaluate('window.undoCaptureHide();true')}
  assert.ok(painted>0,'Capture had no visible paint');
  return {clip,measurement,painted,png};
}
function checkBrowser(b,s,view){
  const stats=b.stats();
  if(s.denied())throw Error(`Refused fixture requests: ${quote(s.refusals)}`);
  assert.deepEqual(stats,{blocked:0,errors:0});
  if(view)assert.equal(s.responses.length+s.events.length,0,'Isolated mode received application data; use flow');
}
async function withPage(view,fn,legacy=false){
  const launch=performance.now();
  const s=await serve(view,!view,undefined,site,true);
  try{
    return await browser(s.origin,async b=>{
      await b.send('Page.addScriptToEvaluateOnNewDocument',{source:`window.captureLegacySemantics=${legacy};\n`+
        script('semantics.js')+'\n'+script('auto-page.js')});
      const start=performance.now();
      await b.send('Page.navigate',{url:s.origin+(view?'/view':'/?session=ses_replay0001')});
      await b.until('!!window.autoRuntime');
      await b.evaluate(`(()=>{
        if(location.pathname==='/view')document.getElementById('root').id='capture-replay-root';
        const style=document.createElement('style');
        style.textContent='input,textarea,[contenteditable]{caret-color:transparent!important}';
        document.head.append(style);
        return true;
      })()`);
      return fn(b,s,start,launch);
    });
  }finally{s.close()}
}
async function navigate(plan,PNG,legacy){
  return withPage(false,async(b,s,start,launch)=>{
    await b.until(`!!document.querySelector('[data-session-search-input] input')`);
    const waitFor=async(predicate,message)=>{
      const deadline=performance.now()+6000;
      while(!predicate()){
        if(performance.now()>deadline)throw Error(message);
        await b.pause(40);
      }
    };
    await waitFor(()=>s.events.some(event=>event.channel==='/api/event'||event.channel==='/api/global/event'),'No synthetic event stream');
    const result=[];
    let focusedSelector;
    const focus=selector=>b.until(`(async()=>{
      const elements=document.querySelectorAll(${quote(selector)});
      if(elements.length>1)throw Error('Ambiguous focus selector');
      const el=elements[0];
      if(!el||el.matches(':disabled')||!el.checkVisibility())return false;
      el.focus({preventScroll:true});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return document.activeElement===el;
    })()`);
    for(const step of plan){
      if(step.action==='focus'){
        focusedSelector=step.selector;
        await focus(focusedSelector);
      }
      if(step.action==='click'){
        await b.until(`(()=>{
          const nodes=[...document.querySelectorAll(${quote(step.selector)})].filter(el=>el.checkVisibility());
          if(nodes.length>1)throw Error('Ambiguous click selector');
          const node=nodes[0];
          if(!node||node.matches(':disabled,[aria-disabled=true]'))return false;
          node.click();
          return true;
        })()`);
      }
      if(step.action==='type'){
        if(focusedSelector)await focus(focusedSelector);
        const field=await b.evaluate(`(()=>{
          const el=document.activeElement;
          return {tag:el.tagName,type:el.getAttribute('type'),text:el.matches('input[type=text],input[type=search],textarea,input:not([type])')};
        })()`);
        assert.ok(field.text,`Focus a text input first: ${quote(field)}`);
        await b.send('Input.insertText',{text:step.text});
        if(focusedSelector)await b.until(`document.querySelector(${quote(focusedSelector)})?.value.includes(${quote(step.text)})`);
      }
      if(step.action==='searchResponse')await waitFor(()=>s.journal.some(entry=>
        entry.request?.path==='/api/openchamber/message-search/sessions'&&
        entry.request.query.some(([key,value])=>key==='q'&&value===step.text)),'No synthetic search response');
      if(step.action==='key')for(const type of ['keyDown','keyUp']){
        const key=step.key==='Settings'?{key:',',code:'Comma',windowsVirtualKeyCode:188,modifiers:2}:
          {key:'Escape',code:'Escape',windowsVirtualKeyCode:27};
        await b.send('Input.dispatchKeyEvent',{type,...key});
      }
      if(step.action==='emit')s.emit();
      if(step.action==='capture'){
        console.log('Capture',step.id);
        const expression=`autoCapture.capture(${quote(step.target)})`;
        await b.until(`!!${expression}`);
        await readyFrame(b);
        const state=await b.evaluate(expression);
        assert.ok(state,'Boundary changed before capture completed; wait for the scene to settle');
        const ready=performance.now();
        const navigationMs=ready-start;
        checkBrowser(b,s,false);
        result.push({id:step.id,state,navigationMs,fullNavigationMs:ready-launch,...await frame(b,PNG)});
      }
    }
    checkBrowser(b,s,false);
    return result;
  },legacy);
}
async function navigateScenes(scenes,PNG,legacy=false){
  const result=[];
  for(const plan of scenes)result.push(...await navigate(plan,PNG,legacy));
  return result;
}
function mountUrl(state,manifest){
  assert.match(state.id,targetId);
  const module=state.id.split('#')[0];
  assert.ok(Object.hasOwn(manifest,module),'Component absent from sealed site manifest');
  assert.match(manifest[module],/^assets\/[\w.-]+\.js$/);
  return '/'+manifest[module];
}
async function render(entries,manifest,PNG,{legacy=false,poison=false}={}){
  const result=[];
  for(const {id,state} of entries){
    result.push(await withPage(true,async(b,s,start,launch)=>{
      console.log('Open',id,state.id,quote(state.box));
      const entryAt=performance.now();
      const clean=await b.evaluate(`!window.__capturePoison&&!sessionStorage.getItem('capture-proof-poison')&&
        !document.documentElement.style.getPropertyValue('--capture-proof-poison')&&
        !window.__captureTypes?.has('capture-proof-poison')`);
      assert.equal(clean,true,'Previous target contaminated this realm');
      assert.equal(await b.evaluate('document.getElementById("capture-replay-root").childElementCount'),0,'Isolated root was populated before mount');
      const chunk=mountUrl(state,manifest);
      const owner=await b.evaluate(`autoCapture.mount(${quote(state)},${quote(chunk)})`);
      await readyFrame(b);
      const readyAt=performance.now();
      assert.equal(owner.owner,state.id);
      assert.equal(owner.rootChildren,1);
      assert.equal(owner.appRuntimeStarted,false,'Application runtime started in /view');
      assert.deepEqual(owner.appNavigationEntries,['/view']);
      const rendered=await frame(b,PNG);
      const left=await b.evaluate('autoCapture.unmount()');
      assert.equal(left,0,'React unmount did not remove the output');
      checkBrowser(b,s,true);
      const poisonWritten=poison?await b.evaluate(`(()=>{
        window.__capturePoison=true;
        window.__captureTypes.set('capture-proof-poison',true);
        sessionStorage.setItem('capture-proof-poison','retained');
        document.documentElement.style.setProperty('--capture-proof-poison','1');
        return !!window.__capturePoison&&window.__captureTypes.has('capture-proof-poison')&&sessionStorage.getItem('capture-proof-poison')==='retained'&&
          document.documentElement.style.getPropertyValue('--capture-proof-poison')==='1';
      })()`):false;
      if(poison)assert.equal(poisonWritten,true,'Contamination control did not run');
      return {id,owner,chunk,clean,poisonWritten,emptyAfterUnmount:left,offline:[...s.offline].sort(),mountMs:readyAt-entryAt,
        pageToReadyMs:readyAt-start,isolatedMs:readyAt-launch,...rendered};
    },legacy));
  }
  return result;
}
const middle=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
async function run({cmd,dir,checksum,out,caller,PNG,runs}){
  const build=verifySite(site,true);
  const manifest=JSON.parse(read(site+'/assets/capture-registry.json',2**20));
  const observedEnvironment=environment(site);
  if(cmd==='record-auto'){
    assert.ok(!fs.existsSync(dir),'Use a new output directory');
    const plan=JSON.parse(read(path.resolve(caller,checksum),16384));
    validate(plan);
    const entries=await navigateScenes(plan,PNG);
    const preview=await render(entries,manifest,PNG);
    // Reject incompatible boundaries before issuing a worker approval.
    for(const [i,entry] of entries.entries()){
      const candidate=preview[i];
      assert.deepEqual(candidate.measurement,entry.measurement,`Different rendered semantics or viewport geometry for ${entry.id}; use flow`);
      assert.equal(pixels(PNG,entry.png,candidate.png).changed,0,`Different pixels for ${entry.id}; use flow`);
    }
    fs.mkdirSync(dir);
    const captures=entries.map(({png,...entry})=>{
      write(path.join(dir,entry.id+'.png'),png);
      return {...entry,sha256:hash(png)};
    });
    write(path.join(dir,'state.json'),{schema:3,semantics:2,source:'lab-automatic-react',build,environment:observedEnvironment,viewport,plan,captures});
    const digest=hash(fs.readFileSync(path.join(dir,'state.json')));
    const approval=path.join(approvals,digest);
    if(!fs.existsSync(approval))fs.writeFileSync(approval,'synthetic-auto-v3\n',{flag:'wx'});
    console.log('sha256',digest);
    return;
  }
  assert.match(checksum,trustedDigest);
  assert.ok(!fs.existsSync(out),'Use a new output directory');
  const bytes=read(path.join(dir,'state.json'),2**22);
  assert.equal(hash(bytes),checksum,'Untrusted record');
  assert.equal(read(path.join(approvals,checksum),64).toString(),'synthetic-auto-v3\n','Not approved');
  const pack=JSON.parse(bytes);
  assert.equal(pack.schema,3);
  assert.equal(pack.source,'lab-automatic-react');
  assert.equal(pack.build,build);
  assert.deepEqual(observedEnvironment,pack.environment,'Rendering environment differs');
  assert.deepEqual(viewport,pack.viewport);
  validate(pack.plan);
  const entries=pack.captures.map(entry=>{
    assert.match(entry.id,name);
    const png=read(path.join(dir,entry.id+'.png'),2**22);
    assert.equal(hash(png),entry.sha256,'Wrong reference PNG');
    return {...entry,png};
  });
  const samples=[];
  const comparisons=[];
  let latest;
  const legacy=pack.semantics!==2;
  for(let i=0;i<runs;i++){
    latest=await render(i%2?[...entries].reverse():entries,manifest,PNG,{legacy,poison:runs>1});
    const navigation=runs>1?await navigateScenes(pack.plan,PNG,legacy):null;
    for(const candidate of latest){
      const index=entries.findIndex(entry=>entry.id===candidate.id);
      const reference=entries[index];
      assert.deepEqual(candidate.measurement,reference.measurement,`Different semantics or viewport geometry for ${reference.id}`);
      const diff=pixels(PNG,reference.png,candidate.png);
      assert.equal(diff.changed,0,`Different pixels for ${reference.id}`);
      if(navigation)assert.deepEqual(navigation[index].measurement,reference.measurement,'Navigation reached a different state');
      comparisons.push({run:i+1,id:reference.id,...diff,painted:[reference.painted,candidate.painted],
        chunk:candidate.chunk,cleanRealm:candidate.clean,poisonWritten:candidate.poisonWritten,
        measurement:candidate.measurement,owner:candidate.owner,emptyAfterUnmount:candidate.emptyAfterUnmount,offline:candidate.offline});
      samples.push({run:i+1,id:reference.id,mountMs:candidate.mountMs,coldViewMs:candidate.pageToReadyMs,
        isolatedMs:candidate.isolatedMs,navigationMs:navigation?.[index].navigationMs??reference.navigationMs,
        fullNavigationMs:navigation?.[index].fullNavigationMs??reference.fullNavigationMs??null});
    }
  }
  const timings=entries.map(({id})=>{
    const rows=samples.filter(row=>row.id===id);
    return {id,medianMountMs:middle(rows.map(x=>x.mountMs)),medianColdViewMs:middle(rows.map(x=>x.coldViewMs)),
      medianNavigationMs:middle(rows.map(x=>x.navigationMs)),medianIsolatedMs:middle(rows.map(x=>x.isolatedMs)),
      medianFullNavigationMs:rows[0].fullNavigationMs===null?null:middle(rows.map(x=>x.fullNavigationMs))};
  });
  fs.mkdirSync(out);
  for(const entry of entries){
    write(path.join(out,entry.id+'-app.png'),entry.png);
    write(path.join(out,entry.id+'-view.png'),latest.find(frame=>frame.id===entry.id).png);
  }
  write(path.join(out,'comparison.json'),{build,environment:observedEnvironment,viewport,comparisons,samples,timings});
  console.log(timings);
}
module.exports={run,treeDigest};
