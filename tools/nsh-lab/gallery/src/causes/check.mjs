import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {sha} from './input.mjs';
const root=path.resolve(process.argv[2]),box=fs.mkdtempSync(path.resolve('cause-check-'));
const rows=fs.readFileSync(root+'/observations.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s));
const checks=[];
try{
  const pair=({reference,candidate,changes,unit,id,theme,side,viewport,schema})=>({reference,candidate,changes,unit,id,theme,side,viewport,schema});
  const input=rows.map(pair);
  for(const r of input)for(const s of [r.reference,r.candidate])fs.copyFileSync(root+'/'+s.png,box+'/'+s.png);
  function check(label,cases,verify,code=0){
    const file=box+'/pairs.jsonl';
    fs.writeFileSync(file,cases.map(r=>JSON.stringify(r)).join('\n')+'\n');
    const proc=spawnSync(process.execPath,['src/causes/report.mjs',file,'--json'],{encoding:'utf8',timeout:60000});
    assert.equal(proc.status,code,proc.stderr);
    const result=JSON.parse(proc.stdout);
    verify(result);
    checks.push({label,summary:result.summary,harness:result.harness,ambiguous:result.ambiguous.length,hypotheses:result.hypotheses.map(g=>[g.path,g.views.length])});
  }
  check('pairs without intervention',input,r=>{
    assert.equal(r.groups.length,0);
    assert.equal(r.ambiguous.length,16);
    assert.deepEqual(r.hypotheses.map(h=>h.views.length).sort(),[4,4,8]);
  });
  const spinner=input.find(r=>r.unit==='agents-page'&&r.id==='agents-page-load-failed'&&r.theme==='light');
  for(const prefix of ['different','repeat']){
    const png=prefix+'-'+spinner.reference.png;
    fs.copyFileSync(root+'/'+png,box+'/'+png);
    const restored={...spinner.reference,png,sha256:sha(fs.readFileSync(box+'/'+png))};
    check('model spinner '+prefix,[{...spinner,candidate:spinner.reference,restored}],r=>{
      assert.equal(r.harness.length,0);
      assert.equal(r.ambiguous.length,Number(prefix==='different'));
      if(prefix==='different'){
        assert.equal(r.ambiguous[0].reason,'restoration mismatch');
        assert.ok(r.ambiguous[0].residual>0);
      }else assert.equal(r.summary.unchanged,1);
    });
  }
  const sample=input[0],candidate=sample.candidate;
  check('restoration drift on matching and changed frames',[
    {...sample,candidate:sample.reference,restored:candidate},
    {...input[1],restored:input[1].candidate},
    {...input[2],candidate:input[2].reference,restored:input[2].reference}
  ],r=>{
    assert.equal(r.summary.restorationFailures,2);assert.equal(r.summary.unchanged,1);
    assert.equal(r.summary.restored,1);assert.equal(r.ambiguous.length,2);
    assert.equal(r.groups.length,0);
  });
  const control={...sample.reference,path:sample.changes[0].path};
  check('only tested sources', [{...sample,selected:[control.path],reverts:[control],restored:sample.reference}],r=>{
    assert.equal(r.scope[0].changes.length,3);assert.equal(r.scope[0].filtered.length,2);
    assert.deepEqual(r.scope[0].tested,[control.path]);assert.equal(r.groups[0].amongTestedOnly,true);
  });
  check('missing control', [{...sample,reverts:[control]}],r=>{
    assert.equal(r.scope[0].missing.length,2);assert.equal(r.groups.length,0);assert.equal(r.ambiguous.length,1);
  });
  const override=change=>({...sample,candidate:{...candidate,...change}});
  fs.symlinkSync(candidate.png,box+'/alias.png');
  const truncated=fs.readFileSync(box+'/'+candidate.png).subarray(0,50);
  fs.writeFileSync(box+'/bad.png',truncated);
  const failures=[
    override({png:'../'+path.basename(box)+'/'+candidate.png}),
    override({png:box+'/'+candidate.png}),override({png:'alias.png'}),
    override({sha256:'a'.repeat(64)}),override({png:'bad.png',sha256:sha(truncated)}),
    {...sample,viewport:{...sample.viewport,width:sample.viewport.width+1}},
    override({errors:['fixture failed']}),override({regions:[{...candidate.regions[0],width:-10}]}),
  ];
  check('invalid captures do not erase good pairs',[...failures,sample],r=>{
    assert.equal(r.harness.length,failures.length);
    assert.equal(r.summary.different,1);
    assert.equal(r.hypotheses.length,1);
  },2);
  const invalid=[];
  for(const field of ['reference','candidate','restored','revert']){
    const shot=field==='reference'?sample.reference:sample.candidate;
    const t=shot.regions.find(r=>r.id===sample.id),other=shot.regions.filter(r=>r!==t);
    for(const regions of [other,[...other,t,t],[...other,{...t,x:-10000}]]){
      const bad={...shot,regions,errors:[]};
      invalid.push(field==='revert'?{...sample,reverts:[{...bad,path:sample.changes[0].path}]}:{...sample,[field]:bad});
    }
  }
  check('missing, duplicate or clipped target in each capture',[...invalid,sample],r=>{
    assert.equal(r.harness.length,12);assert.equal(r.summary.different,1);
    assert.equal(r.harness.filter(e=>e.reason==='missing or duplicate target').length,8);
    assert.equal(r.harness.filter(e=>e.reason==='target clipped').length,4);
  },2);
  const rect={x:0,y:0,...sample.viewport};
  check('coincident peers and their parent',[override({regions:[
    {...rect,id:sample.id,parent:null},{...rect,id:'first',parent:sample.id},{...rect,id:'second',parent:sample.id}
  ]})],r=>{assert.equal(r.summary.nestedDuplicates,1);assert.equal(r.summary.coveredPeers,1)});
  check('unknown source', [{...sample,changes:[]}],r=>{
    assert.equal(r.groups.length+r.hypotheses.length,0);assert.equal(r.ambiguous.length,1);
  });
  check('two plausible sources', [{...sample,changes:[sample.changes[0],{...sample.changes[0],symbol:'AnotherSite'}]}],r=>{
    assert.equal(r.groups.length+r.hypotheses.length,0);assert.equal(r.ambiguous.length,1);
  });
  check('clean baseline',input.map(r=>({...r,candidate:r.reference})),r=>assert.equal(r.summary.unchanged,16));
  console.log(JSON.stringify(checks,null,2));
}finally{fs.rmSync(box,{recursive:true,force:true})}
