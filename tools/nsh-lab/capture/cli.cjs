'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {browser}=require('./browser.cjs'),{serve,routes}=require('./server.cjs');
const [cmd,where,checksum,dest,...rest]=process.argv.slice(2);
const dir=path.resolve(where||'.'),out=path.resolve(dest||'.');
const caller=process.cwd();
const {state,reference,script,approvals}=require('./paths.cjs');
process.chdir(state);process.umask(0o077);
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const {PNG}=require(path.join(reference,'node_modules/.bun/pngjs@5.0.0/node_modules/pngjs'));
let build;
const paths={search:'session/SessionSearchInput',menu:'search/SearchInMenu',form:'chat/FormDock'};
const viewport={width:1440,height:900};
const save=(name,bytes)=>fs.writeFileSync(name,bytes,{flag:'wx'});
const saveJson=(name,value)=>save(name,JSON.stringify(value,null,2)+'\n');
function safe(s){
  if(!s||!Object.hasOwn(paths,s.id))throw Error('Rejected non-fixture input');
  const values=JSON.stringify(s);
  if(/bearer\s|password|secret|api[_-]?key|authorization|cookie|private.key|https?:\/\/|@import|url\(|sk-[a-z0-9]{12}|\/Users\/|\/home\//i.test(values))throw Error('Rejected unsafe field');
  if(!['','Replay','Re','Red',undefined].includes(s.props.value))throw Error('Rejected search');
  if(s.store.draft)for(const v of Object.values(s.store.draft.values))if(!['','Blue','Sky','Red'].includes(v.text))throw Error('Rejected answer');
  if(s.props.form)assert.deepEqual(s.props.form,routes['/api/form'].data[0]);
}
async function withPage(view,fn){
  const s=await serve(view);
  try{return await browser(s.origin,async b=>{
    await b.send('Page.addScriptToEvaluateOnNewDocument',{source:script('semantics.js')+'\n'+script('page.js')});
    await b.send('Page.navigate',{url:s.origin+(view?'/view':'/?session=ses_replay0001')});
    await b.until('!!window.lab');
    await b.evaluate(`(()=>{const style=document.createElement('style');style.textContent='input,textarea{caret-color:transparent!important}';document.head.append(style)})()`);
    await b.evaluate(`document.fonts.ready.then(()=>true)`);
    return fn(b,s);
  })}finally{s.close()}
}
async function shot(b,id,recording=false){
  await b.pause(500);
  const m=await b.evaluate(`captureKit.measure('${id}')`);
  if(!m||!m.controls.length)throw Error('Empty component: '+id);
  const r=m.rect,x=Math.floor(r.x),y=Math.floor(r.y);
  const clip={x,y,width:Math.ceil(r.x+r.width)-x,height:Math.ceil(r.y+r.height)-y,scale:1};
  const png=Buffer.from((await b.send('Page.captureScreenshot',{clip,format:'png'})).data,'base64');
  const selector={form:'.chat-input-column.absolute',search:'[data-session-search-input]',menu:'[data-search-in-menu]'}[id];
  await b.evaluate(`document.querySelector('${selector}').style.setProperty('visibility','hidden','important')`);
  await b.pause(90);
  const hidden=Buffer.from((await b.send('Page.captureScreenshot',{clip,format:'png'})).data,'base64');
  let underlay;
  if(recording&&id==='menu'){
    const l=Math.max(x-64,0),t=Math.max(y-64,0);
    const area={x:l,y:t,width:Math.min(1440,x+clip.width+64)-l,height:Math.min(900,y+clip.height+64)-t,scale:1};
    assert.equal(await b.evaluate(`getComputedStyle(document.querySelector('${selector}')).visibility`),'hidden');
    underlay={area,data:(await b.send('Page.captureScreenshot',{clip:area,format:'png'})).data};
  }
  await b.evaluate(`document.querySelector('${selector}').style.removeProperty('visibility')`);
  const [visible,absent]=[png,hidden].map(data=>PNG.sync.read(data).data);
  let painted=0;
  for(let i=0;i<visible.length;i+=4)if([0,1,2].some(k=>Math.abs(visible[i+k]-absent[i+k])>12))painted++;
  assert.ok(painted>50,'No visible component');
  const component='packages/ui/src/components/'+paths[id]+'.tsx';
  const regions=[{id:'root',parent:null,x:0,y:0,width:clip.width,height:clip.height,component}];
  for(const [i,{box}] of m.controls.entries()){
    const a=Math.max(0,Math.floor(box.x)-x),c=Math.max(0,Math.floor(box.y)-y);
    const width=Math.min(clip.width,Math.ceil(box.x+box.width)-x)-a,height=Math.min(clip.height,Math.ceil(box.y+box.height)-y)-c;
    if(width>0&&height>0)regions.push({id:'control-'+i,parent:'root',x:a,y:c,width,height});
  }
  assert.equal(b.stats().errors,0);
  return {png,painted,underlay,measurement:m,frame:{build,png:id+'.png',sha256:hash(png),regions,errors:[]}};
}
const actions={
  'focus-form':'.chat-input-column.absolute textarea','focus-search':'[data-session-search-input] input',
  'open-menu':'[data-search-in-trigger]',titles:'[data-search-in-option=titles]',everything:'[data-search-in-option=everything]',
  'next-field':'.chat-input-column.absolute button[aria-label="Question 2: Notes"]',
  'first-field':'.chat-input-column.absolute button[aria-label="Question 1: Color"]'
};
const defaults=['focus-form','Blue','save-form','focus-search','Replay','save-search','open-menu','save-menu'];
const words=['Blue','Replay','Sky','Red','Re'];
function validateAction(step){
  if(![...Object.keys(actions),...words,'save-form','save-search','save-menu','escape','emit-form','settle'].includes(step))throw Error('Only synthetic navigation actions are allowed');
}
async function record(plan){
  const captures=await withPage(false,async(b,s)=>{
    const {evaluate,click,send,pause,until}=b;
    await until(`!!document.querySelector('[data-session-search-input] input')`);
    await pause(1800);
    if(!await evaluate(`!!document.querySelector('.chat-input-column.absolute textarea')`)){
      await evaluate(`document.querySelectorAll('.oc-ui-start-align').forEach(n=>{if(n.textContent==='Replay fixture'&&n.closest('[role=button]'))n.dataset.labRow='true'})`);
      await click('[data-lab-row]');
    }
    await until(`!!document.querySelector('.chat-input-column.absolute textarea')`);
    s.emit();await pause(350);
    const captured=[];
    async function take(id){
      if(captured.some(x=>x.state.id===id))throw Error('Use one snapshot per unit per recording');
      await until(`!!captureKit.measure('${id}')`);
      await pause(500);
      const state=await evaluate(`captureKit.state('${id}')`);safe(state);
      const frame=await shot(b,id,true);
      const responses=[...new Map(s.responses.map(r=>[r.route,r])).values()];
      assert.ok(responses.some(r=>r.route==='/api/session')&&responses.some(r=>r.route==='/api/form'));
      assert.ok(s.events.some(e=>e.body.type==='form.created'));
      captured.push({state,...frame,responses,sequence:s.responses.map(r=>r.route),events:[...s.events]});
      console.log(id,frame.measurement.rect,frame.measurement.controls.length);
    }
    for await(const step of plan){
      validateAction(step);
      if(step.startsWith('save-'))await take(step.slice(5));
      else if(step==='emit-form')s.emit();
      else if(step==='settle')await pause(700);
      else if(step==='escape'){
        for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      }else if(words.includes(step))await send('Input.insertText',{text:step});
      else{
        await until(`!!document.querySelector(${JSON.stringify(actions[step])})`);
        await click(actions[step]);
      }
      await pause(160);
    }
    if(!captured.length)throw Error('No snapshots');
    return captured;
  });
  fs.mkdirSync(dir);
  const states=captures.map(({png,frame,...rest})=>{save(path.join(dir,frame.png),png);return {frame,...rest}});
  saveJson(dir+'/state.json',{schema:1,source:'lab-synthetic',build,viewport,environment:require('./environment.cjs').environment(),states});
  const digest=hash(fs.readFileSync(dir+'/state.json'));
  if(!fs.existsSync(path.join(approvals,digest)))save(path.join(approvals,digest),'synthetic-v1\n');
  console.log('sha256',digest);
}
function load(){
  if(!/^[a-f0-9]{64}$/.test(checksum||''))throw Error('Trusted SHA-256 required');
  function read(file){
    const f=path.join(dir,file),stat=fs.lstatSync(f);
    if(!stat.isFile()||stat.size>2**20)throw Error('Invalid artifact');
    return fs.readFileSync(f);
  }
  const data=read('state.json');
  if(hash(data)!==checksum)throw Error('Untrusted record');
  if(!fs.existsSync(path.join(approvals,checksum))||!fs.lstatSync(path.join(approvals,checksum)).isFile())throw Error('Not recorded by this trusted lab');
  const pack=JSON.parse(data);
  if(pack.schema!==1||pack.source!=='lab-synthetic'||pack.build!==build)throw Error('Wrong build or source');
  for(const item of pack.states){
    safe(item.state);
    for(const r of item.responses)if(!Object.hasOwn(routes,r.route)||JSON.stringify(r.body)!==JSON.stringify(routes[r.route]))throw Error('Unknown response');
    item.png=read(item.state.id+'.png');
    if(hash(item.png)!==item.frame.sha256)throw Error('Wrong PNG');
  }
  return pack;
}
async function replay(){
  const pack=load();
  const renderingEnvironment=require('./environment.cjs').environment();
  if(!pack.environment)throw Error('Recording has no rendering fingerprint; record it again');
  assert.deepEqual(renderingEnvironment,pack.environment,'Rendering environment differs');
  fs.mkdirSync(out);
  const rows=[],scores=[];
  for(const item of pack.states){
    const {state,frame,png,measurement}=item,{id,unit}=state;
    const result=await withPage(true,async(b,s)=>{
      const session=item.responses.find(r=>r.route==='/api/session').body.data[0];
      await b.evaluate(`captureKit.mount(${JSON.stringify(state)},${JSON.stringify(session)})`);
      if(item.underlay){
        const {area,data}=item.underlay;
        if(id!=='menu'||!/^[a-zA-Z0-9+/=]+$/.test(data)||![area.x,area.y].every(Number.isInteger))throw Error('Invalid backdrop');
        await b.evaluate(`document.body.style.backgroundImage='url(data:image/png;base64,${data})';document.body.style.backgroundRepeat='no-repeat';document.body.style.backgroundPosition='${area.x}px ${area.y}px'`);
      }
      await b.until(`!!captureKit.measure('${id}')`);
      if(id!=='menu'&&Array.isArray(state.focus))await b.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:state.anchor.x+state.anchor.width/2,y:state.anchor.y+state.anchor.height/2});
      await b.evaluate('restoreFocus()');await b.pause(450);
      const next=await shot(b,id);
      assert.equal(s.responses.length+s.events.length+s.denied()+b.stats().blocked,0,JSON.stringify(s.refusals));
      next.offline=[...s.offline].sort();
      return next;
    });
    const reference={...frame,png:id+'-app.png'},candidate={...result.frame,png:id+'-component.png'};
    save(out+'/'+reference.png,png);save(out+'/'+candidate.png,result.png);
    rows.push(require('./pairs.cjs').pair(unit,id,reference,candidate));
    const a=PNG.sync.read(png),c=PNG.sync.read(result.png);
    let changed=0,maxDelta=0,anyDelta=0;
    assert.equal(a.width,c.width);assert.equal(a.height,c.height);
    for(let i=0;i<a.data.length;i+=4){
      const delta=Math.max(...[0,1,2].map(k=>Math.abs(a.data[i+k]-c.data[i+k])));
      maxDelta=Math.max(maxDelta,delta);
      if(delta>0)anyDelta++;
      if(delta>12)changed++;
    }
    const semantic=m=>JSON.stringify([m.text,Object.hasOwn(measurement,'focus')?m.focus:null,m.controls.map(({box,...v},i)=>Object.fromEntries(Object.entries(v).filter(([k])=>Object.hasOwn(measurement.controls[i]??{},k))))]);
    const boxes=m=>[m.rect,...m.controls.map(c=>c.box)].map(b=>[Math.floor(b.x),Math.floor(b.y),Math.ceil(b.x+b.width),Math.ceil(b.y+b.height)]);
    const score={id,semantic:semantic(measurement)===semantic(result.measurement),geometry:JSON.stringify(boxes(measurement))===JSON.stringify(boxes(result.measurement)),painted:[item.painted,result.painted],changed,anyDelta,maxDelta,total:a.width*a.height,legacySemantics:!Object.hasOwn(measurement.controls[0],'focused'),offline:result.offline};
    scores.push(score);console.log(score,result.measurement.rect);
    if(!score.semantic||!score.geometry||changed>0)process.exitCode=1;
  }
  save(out+'/pairs.jsonl',rows.map(r=>JSON.stringify(r)).join('\n')+'\n');saveJson(out+'/comparison.json',scores);
  saveJson(out+'/environment.json',renderingEnvironment);
}
async function main(){
  fs.mkdirSync(approvals,{recursive:true,mode:0o700});
  const registry=fs.lstatSync(approvals);
  if(!registry.isDirectory()||(registry.mode&0o077))throw Error('Approval registry must be private');
  if(cmd==='record-auto'&&where&&checksum&&!dest)return require('./auto.cjs').run({cmd,dir,checksum,caller,PNG});
  if(cmd==='replay-auto'&&where&&checksum&&dest&&(!rest.length||(rest[0]==='--runs'&&/^[2-5]$/.test(rest[1])&&rest.length===2))){
    return require('./auto.cjs').run({cmd,dir,checksum,out,caller,PNG,runs:Number(rest[1]??1)});
  }
  build=require('./seal.cjs').verifySite('site',false);
  if((cmd==='record-flow'&&where&&checksum&&!dest)||(cmd==='replay-flow'&&where&&checksum&&dest&&
    (!rest.length||(rest.length===2&&rest[0]==='--continue'))))
    return require('./flow.cjs').run({cmd,dir,checksum,out,build,viewport,hash,save,saveJson,PNG,caller,continueFile:rest[1]});
  if(cmd==='record'&&where&&!dest){
    if(checksum==='-')return record(require('node:readline').createInterface({input:process.stdin}));
    const steps=checksum?checksum.split(','):defaults;
    steps.forEach(validateAction);
    return record(steps);
  }
  if(cmd==='replay'&&where&&checksum&&dest&&!rest.length)return replay();
  throw Error('Usage: lab record NEW_DIR [ACTIONS] | lab replay DIR SHA256 OUT | lab record-flow NEW_DIR PLAN | lab replay-flow DIR SHA256 OUT [--continue PLAN] | lab record-auto NEW_DIR PLAN | lab replay-auto DIR SHA256 OUT [--runs 2-5]');
}
main().catch(e=>{console.error(e.name,e.message.slice(0,800),e.stack.split('\n').filter(x=>x.includes('/capture/')&&x.trim().startsWith('at ')).slice(0,3));process.exitCode=2});
