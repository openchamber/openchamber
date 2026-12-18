import fs from 'node:fs';
import path from 'node:path';
import {image,validate,readFile,requireValue,sha} from './input.mjs';
import {routes} from './deps.mjs';

const args=process.argv.slice(2),file=path.resolve(args[0]),root=path.dirname(file);
import {setting} from '../machine.mjs';
requireValue(file.startsWith(fs.realpathSync(setting('root'))+'/')&&file.endsWith('.jsonl'),'expected a lab JSONL file');
const manifest=readFile(file,128*1024**2);
const groups=new Map(),hypotheses=new Map(),scenes=new Set(),items=[],harness=[],ambiguous=[];
const scope=[];
const pixels=b=>new Uint32Array(b.buffer,b.byteOffset,b.length/4);
const capture=args.includes('--capture');
function differs(a,b){
  if(a===b)return false;
  if(!capture)return true;
  for(let shift=0;shift<24;shift+=8)if(Math.abs(((a>>>shift)&255)-((b>>>shift)&255))>12)return true;
  return false;
}
const idFor=r=>[r.side,r.unit,r.id,r.theme,`${r.viewport.width}x${r.viewport.height}`].join(':');
const summary={frames:0,unchanged:0,different:0,changedPixels:0,confirmedPixels:0,unassignedPixels:0,restored:0,nestedDuplicates:0,coveredPeers:0};

// Count a changed pixel exactly once. A parent is a repeat only when all of
// its changed pixels belong to actual descendants, never by box size alone.
function areas(mask,regions,w,h){
  const byId=new Map();
  for(const r of regions){
    if(!byId.has(r.id))byId.set(r.id,[]);
    byId.get(r.id).push(r);
  }
  const label=r=>byId.get(r.id).length>1?`${r.id}@${r.parent}:${r.x},${r.y}`:r.id;
  const entries=[];
  for(const r of regions){
    let child=r;
    const ancestors=new Set([r]);
    while(child.parent&&byId.has(child.parent)){
      let parents=byId.get(child.parent);
      if(parents.length>1)parents=parents.filter(p=>child.x>=p.x&&child.y>=p.y&&child.x+child.width<=p.x+p.width&&child.y+child.height<=p.y+p.height);
      if(parents.length!==1)return {problem:'ambiguous parent'};
      child=parents[0];
      if(ancestors.has(child))return {problem:'cyclic region'};
      ancestors.add(child);
    }
    entries.push({r,ancestors});
  }
  entries.sort((a,b)=>b.ancestors.size-a.ancestors.size);
  const owner=new Int32Array(w*h).fill(-1),counts=new Map();
  let duplicates=0,coveredPeers=0,overlap=0,budget=100000000;
  for(const [i,{r}] of entries.entries()){
    let raw=0,unique=0,peerOnly=0;
    const descendants=entries.slice(0,i).filter(e=>e.ancestors.has(r));
    const x0=Math.max(0,Math.floor(r.x)),x1=Math.min(w,Math.ceil(r.x+r.width));
    const y0=Math.max(0,Math.floor(r.y)),y1=Math.min(h,Math.ceil(r.y+r.height));
    budget-=Math.max(0,x1-x0)*Math.max(0,y1-y0);
    if(budget<0)return {problem:'region budget exceeded'};
    for(let y=y0;y<y1;y++)for(let k=y*w+x0;k<y*w+x1;k++){
      if(!mask[k])continue;
      raw++;
      if(owner[k]===-1){owner[k]=i;unique++}
      else if(!entries[owner[k]].ancestors.has(r)){
        overlap++;
        const x=k-y*w;
        if(!descendants.some(({r:d})=>x>=Math.floor(d.x)&&x<Math.ceil(d.x+d.width)&&y>=Math.floor(d.y)&&y<Math.ceil(d.y+d.height)))peerOnly++;
      }
    }
    if(raw&&!unique){if(peerOnly)coveredPeers++;else duplicates++}
    if(unique)counts.set(label(r),unique);
  }
  const sorted=[...counts].sort((a,b)=>b[1]-a[1]);
  return {duplicates,coveredPeers,overlap,regions:sorted.slice(0,6),otherRegionPixels:sorted.slice(6).reduce((sum,[,n])=>sum+n,0),coveredPixels:sorted.reduce((sum,[,n])=>sum+n,0)};
}
function analyze(row,line){
  validate(row);
  const view=idFor(row),{width,height}=row.viewport;
  const key=JSON.stringify([view,row.reference?.build,row.candidate?.build]);
  const read=shot=>{
    const bytes=pixels(image(root,shot,row.viewport));
    const target=shot.regions.filter(r=>r.id===row.id);
    requireValue(target.length===1,'missing or duplicate target');
    const r=target[0];
    const visible=Math.max(0,Math.min(width,r.x+r.width)-Math.max(0,r.x))*Math.max(0,Math.min(height,r.y+r.height)-Math.max(0,r.y));
    requireValue(visible>0&&visible>=Math.min(width*height,r.width*r.height)*0.1,'target clipped');
    return bytes;
  };
  const before=read(row.reference),after=read(row.candidate);
  const restored=row.restored?read(row.restored):null;
  const reversions=(row.reverts??[]).map(r=>({path:r.path,data:read(r)}));
  requireValue(!scenes.has(key),'duplicate scene');
  const mask=new Uint8Array(before.length);
  let changed=0,residual=0,exactPixels=0;
  for(let i=0;i<before.length;i++){
    if(before[i]!==after[i])exactPixels++;
    if(differs(before[i],after[i])){mask[i]=1;changed++}
    if(restored&&restored[i]!==before[i])residual++;
  }
  const paths=row.changes.map(c=>c.path),selected=row.selected??paths;
  const tested=reversions.map(r=>r.path);
  requireValue(Array.isArray(selected)&&selected.every(p=>paths.includes(p))&&tested.every(p=>selected.includes(p)),'invalid source selection');
  scenes.add(key);
  scope.push({line,view,changed,exactPixels,changes:row.changes,tested,filtered:paths.filter(p=>!selected.includes(p)),missing:selected.filter(p=>!tested.includes(p)),residual:restored?residual:null});
  if(residual){
    summary.restorationFailures=(summary.restorationFailures??0)+1;
    ambiguous.push({view,reason:'restoration mismatch',pixels:changed,residual});
    if(changed){summary.different++;summary.changedPixels+=changed;summary.unassignedPixels+=changed}
    return;
  }
  if(restored)summary.restored++;
  if(!changed){summary.unchanged++;return}
  const owners=areas(mask,row.candidate.regions,width,height);
  if(owners.problem){ambiguous.push({view,reason:owners.problem,pixels:changed});summary.different++;summary.changedPixels+=changed;summary.unassignedPixels+=changed;return}
  summary.different++;summary.changedPixels+=changed;summary.nestedDuplicates+=owners.duplicates;
  summary.coveredPeers+=owners.coveredPeers;
  const graph=routes(row);
  const candidates=row.changes.filter(c=>graph.has(c.path));
  const result={line,view,changed,...owners,outsidePixels:changed-owners.coveredPixels,residual:restored?residual:null,causes:[]};
  items.push(result);
  const matches=new Map();
  const isolated=selected.length===reversions.length&&selected.length>0&&candidates.every(c=>tested.includes(c.path))&&
    row.reverts?.every(r=>r.build!==row.candidate.build)&&
    new Set(row.reverts.map(r=>r.build)).size===selected.length&&row.reference.build!==row.candidate.build;
  for(let i=0;i<before.length;i++){
    if(!isolated||!mask[i]||restored&&restored[i]!==before[i])continue;
    let match=null;
    for(const rev of reversions)if(rev.data[i]===before[i]){
      if(match!==null){match=null;break}
      match=rev.path;
    }
    if(match!==null)matches.set(match,(matches.get(match)??0)+1);
  }
  let assigned=0;
  for(const [p,n] of matches){
    const options=candidates.filter(c=>c.path===p);
    if(options.length!==1)continue;
    const c=options[0];
    const signature=sha(JSON.stringify([row.side,p,c.symbol??null,c.before,c.after]));
    if(!groups.has(signature))groups.set(signature,{signature,path:c.path,symbol:c.symbol,before:c.before,after:c.after,line:c.line,views:[],pixels:0,chains:Object.create(null)});
    const group=groups.get(signature);
    group.views.push(view);group.pixels+=n;
    group.chains[row.unit]=graph.get(p);
    result.causes.push({path:p,pixels:n,amongTestedOnly:tested.length<paths.length});
    if(tested.length<paths.length)group.amongTestedOnly=true;
    assigned+=n;
  }
  summary.confirmedPixels+=assigned;
  summary.unassignedPixels+=changed-assigned;
  if(assigned<changed){
    if(candidates.length===1&&!reversions.length){
      const c=candidates[0],signature=sha(JSON.stringify([row.side,c.path,c.symbol??null,c.before,c.after]));
      if(!hypotheses.has(signature))hypotheses.set(signature,{signature,path:c.path,symbol:c.symbol,before:c.before,after:c.after,views:[],chains:Object.create(null)});
      const hypothesis=hypotheses.get(signature);
      hypothesis.views.push(view);hypothesis.chains[row.unit]=graph.get(c.path);
    }
    const reason=!candidates.length?'no verified dependency':!isolated?'missing isolated reversions':'unresolved or overlapping effects';
    ambiguous.push({view,reason,pixels:changed-assigned,candidates:candidates.map(c=>({path:c.path,chain:graph.get(c.path)}))});
  }
}
for(const [index,line] of manifest.toString('utf8').split('\n').entries()){
  if(!line.trim())continue;
  summary.frames++;
  try{analyze(JSON.parse(line),index+1)}
  catch(e){harness.push({line:index+1,reason:e.code??e.message.slice(0,100)})}
}
requireValue(summary.frames>0,'no observations');
const report={schema:1,comparison:capture?'max RGB delta > 12':'exact RGBA',manifest:sha(manifest),summary,scope,groups:[...groups.values()].sort((a,b)=>b.views.length-a.views.length),hypotheses:[...hypotheses.values()],harness,ambiguous,items};
if(args.includes('--score')){
  const truth=JSON.parse(readFile(root+'/truth.json',1024**2));
  let tp=0,fp=0,fn=0;
  for(const expected of truth){
    const item=items.find(r=>r.view===idFor({...expected,side:'nsh',viewport:{width:1080,height:1000}}));
    if(item?.causes.some(c=>c.path===expected.path))tp++;else fn++;
    fp+=item?.causes.filter(c=>c.path!==expected.path).length??0;
  }
  report.score={tp,fp,fn,precision:tp+fp?tp/(tp+fp):null,recall:tp/(tp+fn)};
}
if(args.includes('--json'))console.log(JSON.stringify(report));
else{
  fs.mkdirSync('evidence/causes',{recursive:true});
  const dest=args.includes('--local')&&root===process.env.CAUSE_OUT?root:fs.mkdtempSync(path.resolve('evidence/causes/report-'));
  fs.writeFileSync(dest+'/report.json',JSON.stringify(report,null,2),{flag:'wx'});
  console.log(dest+'/report.json',report.comparison,summary,{harness:harness.length,ambiguous:ambiguous.length,hypotheses:hypotheses.size,score:report.score});
  for(const g of report.groups.slice(0,12))console.log(g.amongTestedOnly?'Among tested sources:':'',g.path,g.symbol??'',g.views.length,'views',g.pixels,'pixels');
  for(const g of report.hypotheses.slice(0,12))console.log('Possible:',g.path,g.symbol??'',g.views.length,'views');
}
if(harness.length)process.exitCode=2;
