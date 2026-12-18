'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {browser}=require('./browser.cjs'),{serve,controlled}=require('./server.cjs'),{environment}=require('./environment.cjs');
const {script,approvals}=require('./paths.cjs');
const quoted=JSON.stringify;
const own=(obj,key)=>Object.hasOwn(obj,key);
const idPattern=/^[a-z][a-z0-9-]{0,47}$/;
const words=['Blue','Red','Sky'];
const unsafe=/password|secret|authorization|cookie|api[_-]?key|https?:\/\/|\/Users\/|\/home\//i;
function validate(plan){
  assert.ok(Array.isArray(plan)&&plan.length>0&&plan.length<=80,'Invalid plan length');
  const names=new Set();
  const fields={capture:['id','target'],click:['selector'],type:['text'],key:['key'],
    expect:['selector','text','absent','disabled'],emit:[],settle:['answer'],release:[]};
  for(const step of plan){
    assert.ok(step&&own(fields,step.action)&&Object.keys(step).every(k=>k==='action'||fields[step.action].includes(k)),'Invalid action');
    assert.ok(!unsafe.test(quoted(step)),'Foreign input');
    if(step.action==='capture'){
      assert.ok(idPattern.test(step.id)&&!names.has(step.id),'Invalid or duplicate capture ID');
      const keys=Object.keys(step.target??{});
      assert.ok(keys.length===1&&['component','selector'].includes(keys[0]),'Use one React name or selector');
      if(keys[0]==='component')assert.match(step.target.component,/^[A-Za-z][\w$]{0,79}$/);
      else selector(step.target.selector);
      names.add(step.id);
    }
    if(['click','expect'].includes(step.action))selector(step.selector);
    if(step.action==='type')assert.ok(words.includes(step.text),'Use synthetic input');
    if(step.action==='key')assert.ok(['Escape','Tab','Enter'].includes(step.key),'Unknown key');
    if(step.action==='settle'){
      const {answer}=step;
      assert.ok(answer&&['Blue','Red'].includes(answer.color)&&
        Object.keys(answer).every(key=>key==='color'||key==='notes')&&
        (answer.notes===undefined||['','Sky'].includes(answer.notes)),'Declare the expected synthetic answer');
    }
    if(step.action==='expect'){
      if(step.text!==undefined)assert.match(step.text,/^[\s\S]{0,100}$/,'Invalid expected text');
      for(const key of ['absent','disabled'])assert.ok([undefined,true,false].includes(step[key]),'Invalid expected property');
    }
  }
  assert.ok(names.size>0,'No capture steps');
}
function selector(value){
  assert.match(value,/^[\s\S]{1,240}$/,'Invalid CSS selector');
}
function clipOf({x,y,width,height},viewport){
  const left=Math.floor(x),top=Math.floor(y),right=Math.ceil(x+width),bottom=Math.ceil(y+height);
  assert.ok(left>=0&&top>=0&&right<=viewport.width&&bottom<=viewport.height&&right>left&&bottom>top,'Target must fit in the viewport');
  return {x:left,y:top,width:right-left,height:bottom-top,scale:1};
}
function pixels(PNG,reference,candidate){
  const a=PNG.sync.read(reference),b=PNG.sync.read(candidate);
  assert.equal(a.width,b.width);
  assert.equal(a.height,b.height);
  let changed=0,anyDelta=0,maxDelta=0;
  for(let i=0;i<a.data.length;i+=4){
    const delta=Math.max(...[0,1,2].map(k=>Math.abs(a.data[i+k]-b.data[i+k])));
    if(delta>12)changed++;
    if(delta)anyDelta++;
    maxDelta=Math.max(maxDelta,delta);
  }
  return {changed,anyDelta,maxDelta,total:a.width*a.height};
}
async function capture(b,step,options){
  const target=quoted(step.target);
  await b.until(`!!flowCapture.boundary(${target})`);
  await b.pause(300);
  await b.evaluate('document.fonts.ready.then(()=>true)');
  const measurement=await b.evaluate(`flowCapture.measure(${target})`);
  const clip=clipOf(measurement.rect,options.viewport);
  const shot=async()=>Buffer.from((await b.send('Page.captureScreenshot',{clip,format:'png'})).data,'base64');
  const png=await shot();
  await b.evaluate(`(()=>{
    const el=flowCapture.boundary(${target});
    const old=el.getAttribute('style');
    el.style.setProperty('opacity','0','important');
    window.unhideCapture=()=>old===null?el.removeAttribute('style'):el.setAttribute('style',old);
  })()`);
  let painted;
  try {painted=pixels(options.PNG,png,await shot()).changed}
  finally {await b.evaluate('window.unhideCapture()')}
  assert.ok(painted>0,'Target has no visible pixels');
  const fonts=await b.evaluate(`({language:navigator.language,dpr:devicePixelRatio,
    fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>[f.family,f.style,f.weight]).sort()})`);
  return {id:step.id,target:step.target,clip,measurement,painted,fonts,sha256:options.hash(png),png};
}
async function transact(plan,options,expected,continuation=[],legacy=false){
  const s=await serve(false,true,expected?.flatMap(step=>step.journal));
  try{
    return await browser(s.origin,async b=>{
      await b.send('Page.addScriptToEvaluateOnNewDocument',{source:`window.captureLegacySemantics=${legacy};\n`+
        script('semantics.js')+'\n'+script('flow-page.js')});
      await b.send('Page.navigate',{url:s.origin+'/?session=ses_replay0001'});
      await b.until(`!!window.lab&&!!document.querySelector('[data-session-search-input] input')`);
      await b.evaluate('flowCapture.hideCaret()');
      await b.pause(1500);
      const composer='.chat-input-column.absolute textarea';
      const consistency=()=>{
        if(s.mismatch())throw Error(s.mismatch());
        if(s.denied()){
          for(const refusal of s.refusals)console.error('Refused',refusal.method,refusal.path);
          throw Error('Fixture refused a request');
        }
        if(b.stats().blocked||b.stats().errors)throw Error(`Browser guards: ${quoted(b.stats())}`);
      };
      consistency();
      const initialOffset=s.journal.length, evidence=[],frames=[];
      let offset=initialOffset;
      for(const [index,step] of [...plan,...continuation].entries()){
        if(index===plan.length){
          consistency();
          s.finishReplay();
        }
        const {action}=step;
        console.log('step',index+1,action,step.id??'');
        if(action==='capture')frames.push(await capture(b,step,options));
        if(action==='click'){
          await b.until(`(()=>{
            const elements=document.querySelectorAll(${quoted(step.selector)});
            if(elements.length>1)throw Error('Click selector is ambiguous');
            if(!elements.length)return false;
            const el=elements[0], r=el.getBoundingClientRect();
            return r.width>0&&r.height>0&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          })()`);
          await b.click(step.selector);
        }
        if(action==='type'){
          assert.ok(await b.evaluate(`document.activeElement.matches('input[type=text],input[type=search],textarea,input:not([type])')`),'Select a text field before typing');
          await b.send('Input.insertText',{text:step.text});
        }
        if(action==='key'){
          const keyCodes={Escape:27,Tab:9,Enter:13};
          for(const type of ['keyDown','keyUp'])await b.send('Input.dispatchKeyEvent',{type,key:step.key,code:step.key,windowsVirtualKeyCode:keyCodes[step.key]});
        }
        if(action==='expect')await b.until(`(()=>{
          const el=document.querySelector(${quoted(step.selector)});
          if(${!!step.absent})return !el;
          return !!el&&(${step.disabled===undefined?'true':`el.matches(':disabled')===${step.disabled}`})&&
            (el.innerText??'').includes(${quoted(step.text??'')});
        })()`);
        if(action==='emit'){
          assert.equal(await b.evaluate(`!!document.querySelector(${quoted(composer)})`),false,'Form already rendered before SSE');
          s.emit();
          await b.until(`!!document.querySelector(${quoted(composer)})`);
        }
        if(action==='settle'){
          for(let n=0;n<50&&!s.journal.some(e=>e.kind==='request');n++)await b.pause(100);
          consistency();
          assert.deepEqual(s.journal.findLast(e=>e.kind==='request')?.answer,step.answer,'Form handler submitted a different answer');
          assert.equal(await b.evaluate(`!!document.querySelector(${quoted(composer)})`),true,'Form vanished before SSE');
          s.settle();
          await b.until(`!document.querySelector(${quoted(composer)})`);
        }
        if(action==='release')s.release();
        await b.pause(180);
        consistency();
        const journal=s.journal.slice(offset).filter(controlled);
        offset=s.journal.length;
        const value={action,journal};
        evidence.push(value);
        console.log(index+1,action,step.id??'',journal.map(e=>e.kind==='event'?e.body.type:e.request.path));
      }
      await b.pause(500);
      consistency();
      assert.ok(!s.journal.slice(offset).some(controlled),'Unexpected controlled effects after last step');
      assert.equal(s.remaining(),0,'Unconsumed recorded effects');
      s.finishReplay();
      return {frames,evidence,boot:s.journal.slice(0,initialOffset),
        guards:{denied:s.denied(),...b.stats(),offline:[...s.offline].sort()},
        incidental:s.journal.slice(initialOffset).filter(entry=>!controlled(entry))};
    });
  }finally{s.close()}
}
function read(file,max){
  const stat=fs.lstatSync(file);
  assert.ok(stat.isFile()&&stat.size<=max,'Invalid artifact');
  return fs.readFileSync(file);
}
async function run(options){
  const {cmd,dir,checksum,out,build,viewport,hash,save,saveJson,PNG,caller,continueFile}=options;
  const env=environment();
  if(cmd==='record-flow'){
    assert.ok(checksum&&!fs.existsSync(dir),'Provide a plan and new output directory');
    const plan=JSON.parse(read(path.resolve(caller,checksum),16384));
    validate(plan);
    const result=await transact(plan,options);
    fs.mkdirSync(dir);
    const frames=result.frames.map(({png,...frame})=>{
      save(path.join(dir,frame.id+'.png'),png);
      return frame;
    });
    const pack={schema:2,semantics:2,source:'lab-synthetic-flow',build,viewport,environment:env,plan,
      frames,evidence:result.evidence,boot:result.boot,incidental:result.incidental,guards:result.guards};
    saveJson(path.join(dir,'state.json'),pack);
    const digest=hash(fs.readFileSync(path.join(dir,'state.json')));
    const approval=path.join(approvals,digest);
    if(!fs.existsSync(approval))save(approval,'synthetic-flow-v2\n');
    console.log('sha256',digest);
    return;
  }
  assert.match(checksum??'',/^[a-f0-9]{64}$/);
  assert.ok(!fs.existsSync(out),'Use a new output directory');
  const bytes=read(path.join(dir,'state.json'),2**22);
  assert.equal(hash(bytes),checksum,'Untrusted record');
  assert.equal(read(path.join(approvals,checksum),64).toString(),'synthetic-flow-v2\n','Not approved');
  const pack=JSON.parse(bytes);
  assert.equal(pack.schema,2);
  assert.equal(pack.source,'lab-synthetic-flow');
  assert.equal(pack.build,build);
  assert.deepEqual(env,pack.environment,'Rendering environment differs');
  assert.deepEqual(viewport,pack.viewport);
  validate(pack.plan);
  const continuation=continueFile?JSON.parse(read(path.resolve(caller,continueFile),16384)):[];
  if(continueFile)validate([...pack.plan,...continuation]);
  const originals=new Map(pack.frames.map(frame=>{
    assert.match(frame.id,idPattern);
    const png=read(path.join(dir,frame.id+'.png'),2**22);
    assert.equal(hash(png),frame.sha256);
    return [frame.id,{...frame,png}];
  }));
  const replay=await transact(pack.plan,options,pack.evidence,continuation,pack.semantics!==2);
  fs.mkdirSync(out);
  const scores=replay.frames.slice(0,originals.size).map(({png,...candidate})=>{
    const {png:original,...reference}=originals.get(candidate.id);
    const score={id:candidate.id,...pixels(PNG,original,png),painted:[reference.painted,candidate.painted],
      geometry:JSON.stringify(reference.clip)===JSON.stringify(candidate.clip),
      semantics:JSON.stringify(reference.measurement)===JSON.stringify(candidate.measurement),
      fonts:JSON.stringify(reference.fonts)===JSON.stringify(candidate.fonts)};
    if(score.changed||!score.geometry||!score.semantics||!score.fonts)process.exitCode=1;
    save(path.join(out,candidate.id+'-reference.png'),original);
    save(path.join(out,candidate.id+'-replay.png'),png);
    return score;
  });
  const continuedFrames=replay.frames.slice(originals.size).map(({png,...frame})=>{
    save(path.join(out,frame.id+'-continued.png'),png);
    return frame;
  });
  saveJson(path.join(out,'comparison.json'),{scores,environment:env,viewport,guards:replay.guards,evidence:replay.evidence.slice(0,pack.plan.length),
    incidental:replay.incidental,
    frames:replay.frames.slice(0,originals.size).map(({png,...frame})=>frame),
    ...(continuation.length&&{continuation:{plan:continuation,evidence:replay.evidence.slice(pack.plan.length),frames:continuedFrames}})});
  console.log(scores);
}
module.exports={run};
