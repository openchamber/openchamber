import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {createHash} from 'node:crypto';
import {snapshot} from './identity.mjs';
import {check as validate} from './binding.mjs';
import {collect,totals} from './records.mjs';
const base='base-e48fb08b/packages/nsh';
const read=file=>fs.readFileSync(file,'utf8');
const files=dir=>fs.readdirSync(`${base}/${dir}`,{recursive:true}).sort();
const slug=/^[a-zA-Z0-9_-]{1,100}$/;
const identifier=value=>value===String(value)&&slug.test(value);
const norm=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const sha=data=>createHash('sha256').update(data).digest('hex');
const bb=JSON.parse(read('src/screens.json'));
const names=Object.keys(JSON.parse(read(`${base}/ui-units.json`)).units);
const nfiles=files('harness/fixtures').filter(f=>f.endsWith('.tsx'));
const rfiles=files('reference/react/fixtures').filter(f=>f.endsWith('.tsx'));
const inputs=files('src').filter(f=>f.endsWith('.states.ts'));
const stored='evidence/discovery/index.json';
const messages=new Map();
for(const locale of ['en','uk'])for(const suffix of ['','.settings']){
  const file=`base-e48fb08b/packages/ui/src/lib/i18n/messages/${locale}${suffix}.ts`;
  if(!fs.existsSync(file))continue;
  for(const [,key,value] of read(file).matchAll(/^\s*'([^']+)':\s*'((?:\\.|[^'\\]){1,100})',/gm)){
    if(!messages.has(key))messages.set(key,[]);
    messages.get(key).push(value.replaceAll("\\'","'"));
  }
}
function proof(){
  const seen=new Map();
  const root=path.dirname(stored);
  if(!fs.existsSync(root))return seen;
  const expected=snapshot();
  const rows=new Map();
  for(const name of fs.readdirSync(root).filter(n=>/^pairs-\w+$/.test(n))){
    const dir=`${root}/${name}`;
    try{
      const key=validate(dir,expected);
      if(!key)continue;
      collect(dir,key,rows);
    }catch{/* Incomplete runs do not supply proof. */}
  }
  for(const pair of rows.values())if(pair.verified){
    const labels=new Set([pair.light,pair.dark].flatMap(r=>[...r.nsh.labels??[],...r.react.labels??[]]));
    seen.set(`${pair.unit}:${pair.digest}:${pair.id}`,{labels,proof:pair.proof});
  }
  return seen;
}
// Only sealed data modules without runtime imports. No BB program is loaded.
function values(text){
  const js=stripTypeScriptTypes(text);
  if(/\b(?:import|require|process|fetch|globalThis|eval|Function|WebSocket)\b/.test(js.replace(/^\s*\/\/.*$/gm,'')))return [];
  const vars=[...js.matchAll(/export\s+const\s+(\w+(?:States|Rows|Cases))\b/g)].map(m=>m[1]);
  if(!vars.length)return [];
  const code=js.replace(/\bexport\s+(?=(const|let|function|class)\b)/g,'')+
    `\nJSON.stringify(Object.entries({${vars}}).filter(([,v])=>Array.isArray(v)).map(([name,v])=>[name,v.flat().map(s=>[s?.id,s?.label,s?.title,s?.name])]))`;
  return JSON.parse(vm.runInNewContext(code,{}, {timeout:100,contextCodeGeneration:{strings:false,wasm:false}}));
}
function index(){
  const groups=[];
  const seen=proof();
  let interactionFiles=0,invalidInteractions=0,totalRecipes=0;
  const sources=new Map(inputs.map(f=>[path.basename(f,'.states.ts'),f]));
  for(const name of new Set([...sources.keys(),...nfiles.concat(rfiles).map(f=>f.slice(0,-4))])){
    const unit=path.basename(name),file=unit+'.tsx',src=sources.get(name);
    const source=src?'src/'+src:null;
    const files=[source,nfiles.includes(file)?'harness/fixtures/'+file:null,rfiles.includes(file)?'reference/react/fixtures/'+file:null];
    const [state,n,r]=files.map(f=>f?read(`${base}/${f}`):'');
    const exports=text=>[...text.matchAll(/export function (\w+Fixture)\s*\(\s*\)/g)].map(m=>m[1]);
    const common=exports(n).filter(f=>exports(r).includes(f)&&norm(f)===norm(unit+'Fixture'));
    const ref=[...r.matchAll(/from ["']@\/(components\/[^"']+)["']/g)].map(m=>m[1]+'.tsx');
    const react=ref.filter(f=>norm(path.basename(f,'.tsx'))===norm(unit));
    const real=n.includes('/'+unit+'"')&&react.length===1&&fs.existsSync('base-e48fb08b/packages/ui/src/'+react[0]);
    const group={unit,files:files.filter(Boolean).map(f=>'packages/nsh/'+f),reference:react[0],component:common[0],states:[],reason:'missing pair'};
    if(react.length)group.files.push('packages/ui/src/'+react[0]);
    if(n&&r&&state){
      group.reason='no common zero-argument fixture or component';
      if(src===`ui/${unit}.states.ts`&&real&&common.length===1&&n.includes('/'+unit+'.states"')&&r.includes('/'+unit+'.states"')){
        group.reason='no unique exported state list';
        try{
          const lists=values(state).filter(([key,items])=>norm(key)===norm(unit+'States')&&items.length&&items.every(([id])=>identifier(id))&&new Set(items.map(([id])=>id)).size===items.length);
          if(lists.length===1){
            const [key,items]=lists[0];
            group.array=key;
            group.states=items.map(([id,...fields])=>({id,labels:fields.filter(x=>x===String(x)&&x.length<=85)}));
            group.reason='generated';
          }
        }catch{group.reason='data needs imports or setup'}
      }
    }
    group.status=group.states.length?'generated':n||r?'example':'unknown';
    const recipeFile=`${base}/units/${unit}/interactions.json`;
    const raw=fs.existsSync(recipeFile)?read(recipeFile):'';
    group.recipes={};
    if(raw){
      interactionFiles++;
      try{
        const rows=JSON.parse(raw);
        if(!Array.isArray(rows))throw Error();
        totalRecipes+=rows.length;
        for(const row of rows){
          if(!row||!identifier(row.id)||row.id in group.recipes||
            !group.states.some(s=>s.id===row.from)||group.states.some(s=>s.id===row.id)||
            !Array.isArray(row.steps)||!row.steps.at(-1)?.waitFor||row.steps.length<2)continue;
          if(!row.steps.every(s=>s instanceof Object&&!Array.isArray(s)&&(
            Object.keys(s).length===1&&(['press','focus','hover','waitFor'].some(k=>identifier(s[k]))||
            ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Escape','Tab','Space','Backspace'].includes(s.key))||
            Object.keys(s).length===2&&identifier(s.type)&&s.text===String(s.text))))continue;
          group.recipes[row.id]=row;
        }
      }catch{invalidInteractions++}
    }
    group.digest=sha(state+n+r+raw);
    const ui=`${base}/src/ui/${unit}.tsx`;
    const text=fs.existsSync(ui)?read(ui):'';
    group.captions=[...new Set([...text.matchAll(/\bt\(\s*["']([\w.-]+)["']/g)].flatMap(m=>messages.get(m[1])??[]))];
    for(const state of [...group.states,...Object.values(group.recipes)]){
      state.labels??=[];
      const result=seen.get(`${unit}:${group.digest}:${state.id}`);
      state.verified=Boolean(result);
      state.proof=result?.proof??null;
      if(result)state.labels.push(...result.labels);
    }
    groups.push(group);
  }
  const byFile=new Map();
  for(const g of groups)for(const f of g.files){
    const key=path.basename(f);
    if(!byFile.has(key))byFile.set(key,new Set());
    byFile.get(key).add(g.unit);
  }
  const lookup=new Map(groups.map(g=>[g.unit,g]));
  const screens=bb.screens.map(s=>({...s,rows:s.rows.map(row=>{
    const units=[...new Set(row.files.flatMap(f=>[...byFile.get(f)??[]]))];
    const candidates=units.flatMap(unit=>{
      const g=lookup.get(unit);
      if(!row.id||!g)return [];
      const prefix=s.screen===unit?unit+'-':'';
      const id=row.id.replace(/^s\d+[-.]/,'').replace(/^tl-(?:dialog-)?/,prefix)
        .replace(/-open-populated$/,'-open').replace(/-open-empty-session$/,'-empty')
        .replace(/-search-no-match$/,'-search-empty').replace(/-search-match$/,'-filtered');
      return [...g.states,...Object.values(g.recipes)].filter(s=>s.id===id).map(s=>`${unit}:${s.id}`);
    });
    const kind=candidates.length===1?'id hint':units.some(u=>lookup.get(u)?.array)?'component only':units.length?'example only':'unknown';
    return {...row,units,candidates,kind};
  })}));
  const rows=screens.flatMap(s=>s.rows);
  const generated=groups.filter(g=>g.states.length);
  const summary={stateFiles:inputs.length,nshFiles:nfiles.length,reactFiles:rfiles.length,unitMappings:names.length,
    pairedFiles:nfiles.filter(f=>rfiles.includes(f)).length,generatedGroups:generated.length,generatedStates:generated.reduce((s,g)=>s+g.states.length,0),
    examples:groups.filter(g=>g.status==='example').length,unknown:groups.filter(g=>g.status==='unknown').length,
    screens:screens.length,cardRows:rows.length,rowsWithFileHint:rows.filter(r=>r.units.length).length,
    rowsWithGeneratedHint:rows.filter(r=>r.units.some(u=>generated.some(g=>g.unit===u))).length,
    verifiedBothThemes:generated.flatMap(g=>g.states).filter(s=>s.verified).length,
    evidence:totals(generated.flatMap(g=>g.states.map(s=>({unit:g.unit,proof:s.proof})))),
    interactionFiles,invalidInteractions,totalRecipes,generatedRecipes:generated.reduce((n,g)=>n+Object.keys(g.recipes).length,0),
    verifiedRecipes:generated.flatMap(g=>Object.values(g.recipes)).filter(s=>s.verified).length,
    rowsWithIdHint:rows.filter(r=>r.candidates.length).length,
    rowsWithIdentifiers:rows.filter(r=>r.id).length,
    identifiedByKind:Object.fromEntries(['id hint','component only','example only','unknown'].map(k=>[k,rows.filter(r=>r.id&&r.kind===k).length])),
    screensWithGeneratedHint:screens.filter(s=>s.rows.some(r=>r.units.some(u=>generated.some(g=>g.unit===u)))).length,
    oldScripts:bb.scriptCount,reachRows:bb.reachCount};
  return {base:'e48fb08b',summary,groups,screens};
}
export function find(){
  const data=index();
  fs.mkdirSync(path.dirname(stored),{recursive:true});
  const tmp=stored+'.'+process.pid;
  fs.writeFileSync(tmp,JSON.stringify(data));fs.renameSync(tmp,stored);
  const args=process.argv.slice(3),query=norm(args.filter(a=>!a.startsWith('--')).join(' '));
  const output=[];
  const related=new Set();
  for(const s of data.screens){
    const direct=query&&norm(s.screen).includes(query);
    const rows=s.rows.filter(r=>direct||query&&[r.id,...r.files].some(t=>t&&norm(t).includes(query)));
    if(direct||rows.length){
      const units=[...new Set(rows.flatMap(r=>r.units))];
      units.forEach(u=>related.add(u));
      output.push({screen:s.screen,number:s.num,card:s.card,rows:rows.length,units,status:'metadata only',hints:rows.filter(r=>r.candidates.length),metadata:rows});
    }
  }
  for(const g of data.groups){
    const all=!query||related.has(g.unit)||[g.unit,...g.files,g.component,...g.captions].some(k=>k&&norm(k).includes(query));
    const states=[...g.states,...Object.values(g.recipes)].filter(s=>all||[s.id,...s.labels].some(k=>norm(k).includes(query)));
    if(!all&&!states.length)continue;
    const list=states.map(({id})=>id);
    output.push({...g,states:list,verified:states.filter(s=>s.verified).map(s=>s.id),proof:Object.fromEntries(states.map(s=>[s.id,s.proof]))});
  }
  if(args.includes('--json'))console.log(JSON.stringify({summary:data.summary,results:output}));
  else{
    console.log(data.summary);
    if(query||args.includes('--all'))for(const row of output){
      if(row.screen)console.log(`BB ${row.screen}: ${row.rows} metadata rows; component hints: ${row.units.join(' ')||'none'}`,row.hints.map(h=>`${h.id} → ${h.candidates.join(',')}`).join('; '));
      else console.log(row.unit,row.status,row.reference??'',row.states.length?row.states.map(id=>row.verified.includes(id)?id+`[paired][${row.proof[id]==='pixels'?'pixels:4':'text/DOM'}]`:id).join(' '):row.reason);
    }
  }
}
export function select(args){
  const data=index();
  if(args[0]==='--wide')return data.groups.filter(g=>g.status==='generated'&&!args.slice(1).includes(g.unit)).map(g=>({...g,ids:g.states.map(s=>s.id)}));
  const groups=new Map();
  for(let arg of args){
    if(arg.startsWith('bb:')){
      const [,num,...parts]=arg.split(':');
      const hints=data.screens.find(s=>String(s.num)===num)?.rows.filter(r=>r.id===parts.join(':'))??[];
      if(hints.length!==1||hints[0].candidates.length!==1)throw Error('Unknown or ambiguous screen state; try find with its component');
      console.log(`Metadata hint ${arg} → ${hints[0].candidates[0]} (synthetic fixture only)`);
      arg=hints[0].candidates[0];
    }
    const [unit,id,...more]=arg.split(':');
    const found=data.groups.filter(g=>g.unit===unit&&g.status==='generated');
    if(found.length!==1||more.length||id!==undefined&&!found[0].states.some(s=>s.id===id)&&!Object.hasOwn(found[0].recipes,id))throw Error(`No unique generated pair: ${arg}`);
    const g=found[0];
    const chosen=groups.get(unit)??{...g,ids:new Set()};
    for(const state of g.states)if(!id||id===state.id)chosen.ids.add(state.id);
    if(id&&Object.hasOwn(g.recipes,id))chosen.ids.add(id);
    groups.set(unit,chosen);
  }
  if(!groups.size)throw Error('Use import UNIT[:ID] ...');
  return [...groups.values()].map(g=>({...g,ids:[...g.ids]}));
}
if(process.argv[1]===import.meta.filename)find();
