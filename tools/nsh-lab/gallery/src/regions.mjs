import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {build} from './build.mjs';

const parser=createRequire(import.meta.url)('../work/node_modules/.bun/@babel+parser@7.29.0/node_modules/@babel/parser/lib/index.js');
const parse=text=>parser.parse(text,{sourceType:'module',plugins:['typescript','jsx']}).program;
const ignored=new Set(['start','end','loc','extra','leadingComments','innerComments','trailingComments','comments']);
const literal=new Set(['BooleanLiteral','NumericLiteral','StringLiteral','NullLiteral']);
const pure=n=>n&&(literal.has(n.type)||n.type==='TemplateLiteral'&&!n.expressions.length||
  n.type==='BinaryExpression'&&pure(n.left)&&pure(n.right));
const expressionSlots={
  CallExpression:['arguments'],OptionalCallExpression:['arguments'],JSXExpressionContainer:['expression'],
  VariableDeclarator:['init'],ConditionalExpression:['consequent','alternate','test'],ReturnStatement:['argument'],
  BinaryExpression:['left','right'],LogicalExpression:['left','right'],IfStatement:['test'],
  ArrowFunctionExpression:['body'],ObjectProperty:['value'],ArrayExpression:['elements']
};
function regions(before,after){
  const result=[];
  function walk(a,b,parent,key){
    if(a===b)return;
    if(Array.isArray(a)&&Array.isArray(b)&&a.length===b.length){
      a.forEach((v,i)=>walk(v,b[i],parent,key));return;
    }
    if(!(a instanceof Object)||!(b instanceof Object)||Array.isArray(a)||Array.isArray(b))throw Error('structure or binding changed');
    if(a.type&&b.type&&before.slice(a.start,a.end)===after.slice(b.start,b.end))return;
    const slot=expressionSlots[parent?.type]?.includes(key);
    if(slot&&pure(a)&&pure(b)&&!(parent.type==='ObjectProperty'&&parent.shorthand)){
      result.push({start:b.start,end:b.end,line:b.loc.start.line,column:b.loc.start.column});return;
    }
    if(a.type!==b.type)throw Error('unsupported expression replacement');
    for(const k of new Set([...Object.keys(a),...Object.keys(b)]))if(!ignored.has(k))walk(a[k],b[k],b,k);
  }
  walk(parse(before),parse(after));
  if(!result.length)throw Error('no probeable runtime expression');
  return result;
}

// Only probe after the unmodified candidate has passed. A change with no
// trustworthy range, an unvisited range, or a failed probe earns no path.
export async function proveRegions({covered,report,c,exercise}){
  const {NSH_LAB_BASE_SOURCE:base,NSH_LAB_CHANGED_PATHS:list,NSH_LAB_SOURCE:source,GALLERY_WORK:work,GALLERY_BUNDLE:bundle}=process.env;
  if(!source||!report.candidate)return;
  const allowed=new Set(covered);
  covered.clear();
  report.regions={};
  if(!list){report.regionReason='Unknown delta: no changed paths supplied';return}
  if(!path.isAbsolute(list)||!fs.lstatSync(list).isFile()||(fs.statSync(list).mode&0o222))throw Error('Expected a read-only absolute changed paths file');
  const paths=JSON.parse(fs.readFileSync(list));
  if(!Array.isArray(paths)||!paths.every(p=>p===String(p)))throw Error('Expected changed path array');
  report.changed=paths;
  if(!base){report.regionReason='No verified base supplied';return}
  if(!path.isAbsolute(base)||!fs.statSync(base).isDirectory()||(fs.statSync(base).mode&0o222))throw Error('Expected a read-only absolute base');
  const originals=new Map();
  const token=randomUUID();
  try{
    for(const p of paths){
      const row=report.regions[p]={};
      if(!allowed.has(p)){row.reason='No scenario for this source';continue}
      try{
        const old=path.join(base,p),fresh=path.join(source,p),target=path.join(work,p);
        for(const f of [old,fresh,target])if(!fs.lstatSync(f).isFile())throw Error('not a regular file');
        const before=fs.readFileSync(old,'utf8'),after=fs.readFileSync(fresh,'utf8');
        if(before!==fs.readFileSync(path.join('base-e48fb08b',p),'utf8')||after!==fs.readFileSync(target,'utf8'))throw Error('baseline or staged content mismatch');
        if((fs.statSync(old).mode&0o111)!==(fs.statSync(fresh).mode&0o111))throw Error('mode changed');
        const spans=regions(before,after);
        let edited=after;
        for(const span of spans.sort((a,b)=>b.start-a.start)){
          const value=after.slice(span.start,span.end);
          const mark=JSON.stringify(`${token}:${p}:${span.start}`);
          edited=edited.slice(0,span.start)+`(console.log(${mark}),${value})`+edited.slice(span.end);
        }
        originals.set(target,after);
        fs.writeFileSync(target,edited);
        row.spans=spans;
      }catch(e){row.reason=e.message}
    }
    if(!originals.size)return;
    const dir=bundle+'-proof';
    await build(dir);
    const offset=c.events.length;
    await exercise(dir,Object.keys(report.regions).filter(p=>report.regions[p].spans));
    const seen=new Set(c.events.slice(offset));
    for(const [p,row] of Object.entries(report.regions)){
      if(!row.spans)continue;
      for(const span of row.spans)span.hit=seen.has(`${token}:${p}:${span.start}`);
      if(row.spans.every(s=>s.hit))covered.add(p);
      else row.reason='Changed expression not reached';
    }
  }catch(e){report.regionReason=e.message;covered.clear()}
  finally{for(const [p,text] of originals)fs.writeFileSync(p,text)}
}
