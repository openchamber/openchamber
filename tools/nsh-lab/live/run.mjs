import fs from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {Engine,json,output} from './engine.mjs'
import {serve} from './control.mjs'
import {openAll,scale,freezeProbe} from './scale.mjs'
import {checkCompiler} from './compiler-check.mjs'
import {single} from './scenario.mjs'
import {state,marker,finish,verify,select} from './form.mjs'
import {parseArgs} from 'node:util'
import {custom,trial} from './custom.mjs'

const {values:args,positionals:[command='prove']}=parseArgs({allowPositionals:true,options:{
  versions:{type:'string',default:'1'},edits:{type:'string',default:'20'},baseline:{type:'boolean'},'one-of-many':{type:'boolean'},
  file:{type:'string',multiple:true},check:{type:'string',multiple:true},'idle-seconds':{type:'string'},lazy:{type:'boolean'},'park-seconds':{type:'string'},scenario:{type:'boolean'}
}})
const engine=new Engine()
try {
  const spec=['custom','trial'].includes(command)?JSON.parse(fs.readFileSync(`${output}/expect.json`)):null
  await engine.start(spec?[spec.path]:args.file,!['custom','validate'].includes(command))
  if(command==='freeze')await freezeProbe(engine,await engine.open(1))
  else if(command==='trial')await trial(engine,spec)
  else if(spec)await custom(engine,spec)
  else if(command==='validate'){
    const expected=JSON.parse(fs.readFileSync(`${output}/expect.json`))
    let step='open-and-fill'
    try{
      const v=await engine.open(1)
      step='title'
      const title=await v.p.eval(`document.querySelector('[data-testid="composer-live-form-surface"]').innerText.split('\\n')[0]`)
      if(title!==(expected.title??'Questions'))throw Error('Unexpected form heading: '+title)
      await marker(v.p,title)
      step='field'
      const label=await v.p.eval(`document.querySelector('[data-testid="composer-live-form-q1"]').innerText.split('\\n')[0]`)
      if(label!==(expected.label??'Retry limit'))throw Error('Unexpected field label: '+label)
      await marker(v.p,label)
      await v.p.shot('filled')
      step='first-answer'
      await finish(v.p,v.session,v.formId)
      await v.p.shot('first-answer')
      step='return-to-custom-answer'
      await v.p.click('[data-testid="composer-live-form-step-1"]')
      await select(v.p)
      verify(await state(v.p),v.session,v.value)
      await finish(v.p,v.session,v.formId)
      fs.writeFileSync(`${output}/scenario-passed`,'live-form')
    }catch(e){
      fs.writeFileSync(`${output}/scenario-failed`,`live-form-${step}`)
      throw e
    }
  }else if(command==='serve'){
    if(args.scenario)engine.actions=JSON.parse(fs.readFileSync(`${output}/scenario.json`)).actions
    if(args.lazy)await Promise.all(Array.from({length:Number(args.versions)},(_,i)=>engine.reserve(i+1)))
    else await openAll(engine,Number(args.versions))
    await serve(engine,Number(args['idle-seconds']),Number(args['park-seconds']))
  } else {
    json('compiler-check',await checkCompiler(engine.compiler))
    if(Number(args.versions)>1)await scale(engine,Number(args.versions),Number(args.edits),args['one-of-many'])
    else await single(engine,await engine.open(1),Number(args.edits),args.baseline)
    for (const check of args.check??[]) {
      const at=check.indexOf('='),name=check.slice(0,at),cwd=`${output}/checks/${name}`
      fs.mkdirSync(cwd,{recursive:true})
      try {
        const result=await promisify(execFile)(check.slice(at+1),[],{cwd,env:{...process.env,NSH_LAB_RUN:cwd},timeout:120000})
        fs.writeFileSync(`${cwd}/output.log`,result.stdout+result.stderr)
      } catch(e) {
        fs.writeFileSync(`${cwd}/output.log`,e.stdout+e.stderr)
        throw Error(`Validator ${name} exited ${e.code}`)
      }
    }
  }
}catch(e){
  console.error(e)
  json('failure',{error:e.stack})
  for(const v of [...engine.versions.values()].slice(0,2)){
    try{
      console.error(v.p.state,await state(v.p),await v.p.eval('document.body.innerText.slice(-370)'))
      await v.p.shot(`fail-${v.i}`)
    }catch{}
  }
  process.exitCode=1
}finally{
  await engine.close()
}
