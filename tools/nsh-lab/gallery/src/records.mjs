import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {effect} from './graphic.mjs';
const sides=['nsh','react'];
const empty='e3b0c44298fc1c14';
const read=f=>JSON.parse(fs.readFileSync(f));
export function latest(rows,pair){
  const id=pair.unit+':'+pair.id;
  const prior=rows.get(id);
  if(!prior||prior.time<pair.time||prior.time===pair.time&&prior.order<=pair.order)rows.set(id,pair);
}
export function collect(dir,key,rows,limit=Infinity){
  const groups=new Map(read(dir+'/sources.json').map(g=>[g.unit,g]));
  const compact=fs.existsSync(dir+'/rows.jsonl'),file=dir+(compact?'/rows.jsonl':'/pairs.json');
  const start=fs.statSync(file).birthtimeMs;
  const summary=compact?null:read(file);
  if(summary&&(summary.key!==key||summary.base!=='ad80162f'))throw Error('Wrong build');
  const cases=compact?fs.readFileSync(file,'utf8').split('\n').slice(0,-1).slice(0,limit).map(s=>JSON.parse(s)):summary.cases;
  const pending=new Map(),local=new Map();
  for(const [order,row] of cases.entries()){
    const g=groups.get(row.unit);
    if(!g?.ids.includes(row.id)||!['light','dark'].includes(row.theme)||compact&&row.key!==key||![row.unit,row.id].every(s=>/^[\w-]+$/.test(s)))throw Error('Invalid receipt');
    const name=row.unit+':'+row.id;
    if(row.theme==='light'){pending.set(name,row);continue}
    const light=pending.get(name);
    if(!light)continue;
    pending.delete(name);
    const pair={unit:row.unit,id:row.id,digest:g.digest,light,dark:row,time:row.observed??start,order,dir};
    const both=[light,row];
    const graphical=both.some(r=>sides.some(k=>r[k]?.textHash===empty||r[k]?.pixels));
    const strict=!compact||graphical||both.some(r=>r.observed);
    for(const r of both){
      for(const k of sides){
        const e=r[k];
        if(!e||e.reason||e.errors?.length||!e.target){r.verified=false;continue}
        if(compact&&(![row.id,row.id+'-frame'].includes(e.target)||!(e.w>0&&e.h>0)||!/^[a-f0-9]{16}$/.test(e.textHash)))r.verified=false;
        if(!compact){
          const png=`${dir}/${row.unit}--${row.id}-${r.theme}-${k}.png`;
          if(!fs.existsSync(png)||createHash('sha256').update(fs.readFileSync(png)).digest('hex')!==e.image)r.verified=false;
        }
        if(strict&&!effect(e)){
          if(r.verified&&!r.observed)pair.retry=true;
          e.reason='missing pixel proof';r.verified=false;
        }
      }
      r.verified=r.verified===true&&!r.reason;
    }
    pair.verified=light.verified&&row.verified;
    pair.proof=!pair.verified?null:both.every(r=>sides.every(k=>effect(r[k])))?'pixels':'dom';
    latest(local,pair);
  }
  for(const pair of local.values())latest(rows,pair);
  return groups;
}
export function totals(pairs){
  const stats={};
  for(const kind of ['pixels','dom']){
    const list=pairs.filter(p=>p.proof===kind);
    stats[kind]={groups:new Set(list.map(p=>p.unit)).size,states:list.length};
  }
  return stats;
}
