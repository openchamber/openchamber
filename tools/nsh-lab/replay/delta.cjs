'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {parse,root,base,SHA,tree,nsh}=require('./engine.cjs');

// Walk equal syntax around changes, rather than attributing a physical line
// to its outer (potentially executed) statement. All gaps must match, including
// comments, declaration syntax and punctuation. Unsupported differences block
// that file, not unrelated files.
function children(node){
  const list=[];
  for(const [field,value] of Object.entries(node)){
    if(/^(leading|trailing|inner)Comments$/.test(field))continue;
    for(const child of Array.isArray(value)?value:[value]){
      if(child?.type&&child.type===String(child.type)&&Number.isInteger(child.start))list.push({field,node:child});
    }
  }
  return list.sort((a,b)=>a.node.start-b.node.start);
}
const primitive=n=>['NumericLiteral','BooleanLiteral','StringLiteral'].includes(n.type);
const simple=n=>primitive(n)||n.type==='Identifier'||
  (n.type==='MemberExpression'&&simple(n.object)&&simple(n.property))||
  (n.type==='BinaryExpression'&&simple(n.left)&&simple(n.right))||
  (n.type==='UnaryExpression'&&['+','-','!','~'].includes(n.operator)&&simple(n.argument));
function valuePosition(parent,field){
  return ({
    VariableDeclarator:['init'],ReturnStatement:['argument'],CallExpression:['arguments'],
    NewExpression:['arguments'],ObjectProperty:['value'],ArrayExpression:['elements'],
    ConditionalExpression:['test','consequent','alternate'],LogicalExpression:['left','right'],
    BinaryExpression:['left','right'],AssignmentExpression:['right'],IfStatement:['test'],
    ArrowFunctionExpression:['body'],UnaryExpression:['argument'],AwaitExpression:['argument'],
    TemplateLiteral:['expressions'],SwitchStatement:['discriminant']
  })[parent]?.includes(field);
}
function spans(before,after){
  const nodes=text=>parse(text,{sourceType:'module',plugins:['typescript'],attachComment:false}).program;
  const sites=[];
  const line=(text,offset)=>text.slice(0,offset).split('\n').length;
  function visit(a,b,parent,field){
    const old=before.slice(a.start,a.end),next=after.slice(b.start,b.end);
    if(old===next)return;
    const left=children(a),right=children(b);
    const skeleton=(text,node,parts)=>{
      let offset=node.start;
      const gaps=[];
      for(const part of parts){
        if(part.node.start<offset)return null;
        gaps.push([part.field,text.slice(offset,part.node.start)]);
        offset=part.node.end;
      }
      return JSON.stringify([...gaps,text.slice(offset,node.end)]);
    };
    const structure=skeleton(before,a,left);
    if(a.type===b.type&&left.length&&structure&&structure===skeleton(after,b,right)){
      for(const [i,child] of left.entries())visit(child.node,right[i].node,b.type,child.field);
      return;
    }
    // Point at the actual candidate text, not the containing function when
    // insertions or removed statements prevent one-to-one syntax alignment.
    let lo=0,end=next.length;
    while(lo<Math.min(old.length,next.length)&&old[lo]===next[lo])lo++;
    while(end>lo&&old.length-(next.length-end)>lo&&old[old.length-1-(next.length-end)]===next[end-1])end--;
    const range={line:line(after,b.start+lo),through:line(after,b.start+Math.max(lo,end-1)),baseLine:line(before,a.start+lo)};
    let target;
    if(valuePosition(parent,field)&&simple(a)&&simple(b)){
      // A changed operator and changed operands require independent evidence.
      if(a.type!=='BinaryExpression'||b.type!=='BinaryExpression'||
          (before.slice(a.left.start,a.left.end)===after.slice(b.left.start,b.left.end)&&
           before.slice(a.right.start,a.right.end)===after.slice(b.right.start,b.right.end)))target=b;
    }
    // A single fluent call inserted on an unchanged receiver, e.g. x.status(200).
    // Probe its only argument, without changing the `this` binding.
    if(parent==='MemberExpression'&&field==='object'&&b.type==='CallExpression'&&
       b.callee.type==='MemberExpression'&&!b.callee.computed&&b.arguments.length===1&&
       primitive(b.arguments[0])&&after.slice(b.callee.object.start,b.callee.object.end)===old)target=b.arguments[0];
    if(!target||/\/[/*]/.test(old+next))sites.push({...range,reason:'unsupported-syntax'});
    else sites.push({...range,start:target.start,end:target.end,column:target.loc.start.column+1});
  }
  visit(nodes(before),nodes(after));
  return sites;
}

function plan(inputs,decisions){
  const files=[],baseDir=process.env.NSH_LAB_BASE_SOURCE||base;
  for(const [file,decision] of Object.entries(decisions)){
    if(decision.slot||!baseDir||![tree,tree.slice(0,8)].includes(inputs.base))continue;
    const ref=path.join(baseDir,file),src=path.join(root,file);
    const skip=reason=>files.push({file,reason,sites:[]});
    if(!file.startsWith('packages/')||!file.endsWith('.ts')||file.endsWith('.d.ts')){skip('outside-runtime');continue}
    if(!fs.existsSync(src)||!fs.existsSync(ref)){skip('added-or-deleted');continue}
    if(!fs.lstatSync(ref).isFile()||!fs.lstatSync(src).isFile()||((fs.statSync(src).mode^fs.statSync(ref).mode)&0o111)){
      skip('file-kind-or-mode');continue;
    }
    if(fs.statSync(src).size>1024*1024||fs.statSync(ref).size>1024*1024){skip('size-limit');continue}
    const candidate=fs.readFileSync(src),baseline=fs.readFileSync(ref);
    const hash=SHA(candidate);
    if(!process.env.NSH_LAB_BASE_SOURCE&&SHA(baseline)!==require('./covered-base.json')[file]){
      skip('unverified-base');continue;
    }
    if(inputs.files[file]&&hash!==inputs.files[file]){skip('input-mismatch');continue}
    const text=candidate.toString();
    if(text.includes('__labObserveValue')||!Buffer.from(text).equals(candidate)){skip('unsupported-input');continue}
    let sites;
    try{sites=spans(baseline.toString(),text)}catch{skip('unmapped-syntax');continue}
    if(!sites.length){skip('no-mapped-delta');continue}
    if(!inputs.files[file])for(const site of sites)site.reason='not-loaded';
    files.push({file,hash,sites});
  }
  return files;
}

function trace(review,inputs,scenario,expected,failed){
  // Initial decisions include read-only placeholders for other validators.
  // Build an independent result, including for paths such as "__proto__".
  const decisions=Object.assign(Object.create(null),review.decisions);
  const paths=[...review.receipt.paths];
  const plans=plan(inputs,review.decisions);
  const pending=plans.flatMap(f=>f.sites.filter(s=>!s.reason).map(site=>({file:f.file,hash:f.hash,site})));
  for(const {site} of pending.slice(24))site.reason='probe-budget';
  const eligible=pending.slice(0,24);
  if(eligible.length){
    const child=spawnSync(process.execPath,[path.join(__dirname,'probe.cjs')],{
      input:JSON.stringify({eligible,scenario,expected,failed}),encoding:'utf8',timeout:20000,maxBuffer:2**20,
      stdio:['pipe','pipe','pipe']
    });
    let evidence;
    if(child.status===0)try{evidence=JSON.parse(child.stdout)}catch{}
    for(const [i,{site}] of eligible.entries()){
      Object.assign(site,evidence?.[i]??{reason:child.error?.code==='ETIMEDOUT'?'probe-timeout':'probe-error'});
    }
  }
  for(const {file,reason,sites} of plans){
    const uncovered=sites.filter(s=>!s.witness).map(s=>({line:s.line,through:s.through,reason:s.reason??'unproven'}));
    const verified=!failed&&!reason&&sites.length>0&&!uncovered.length;
    decisions[file]={reason:reason??(verified?'observed-and-asserted':'unproven-delta'),sites,uncovered};
    if(verified)paths.push(file);
  }
  return {decisions,receipt:{...review.receipt,paths:paths.sort()}};
}
module.exports={trace,spans};
