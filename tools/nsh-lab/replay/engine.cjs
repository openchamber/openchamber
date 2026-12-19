'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createRequire} = require('node:module');
const {createHash} = require('node:crypto');
const setting = require('./machine.cjs');
const assert = require('node:assert/strict');
const tree = 'e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4';
const deps = setting('deps');
if (!fs.existsSync(path.join(deps,'packages/ui/node_modules/happy-dom'))) throw Error('Expected prepared UI dependencies at local.deps');
const dep = createRequire(path.resolve(deps,'packages/ui/package.json'));
const store = path.resolve(deps,'node_modules/.bun');
const {parse} = require(path.join(store,'@babel+parser@7.29.0/node_modules/@babel/parser'));
const {transformSync} = require(path.join(store,'esbuild@0.28.0/node_modules/esbuild'));
const base = setting('base');
const root = path.resolve(process.env.NSH_LAB_SOURCE || base);
const SHA = data => createHash('sha256').update(data).digest('hex');
const files = new Map(), programs = new Map();
let instrument;
// Only the disposable probe process sets this. Always start with the original
// candidate text; translated module factories from the previous pass are invalid.
function observe(edit){
  instrument=edit;
  programs.clear();
}
const ui = 'packages/ui/src/', nsh = 'packages/nsh/src/', web = 'packages/web/server/lib/', sdk = /^@openchamber\/sdk(\/schemas)?$/;
const missing = (name) => () => {throw Error(`Outside replay scenario: ${name}`)};

// Only ComposerHost needs a slice: its policy and submit callback live inside the JSX.
// Match an AST node exactly once. A changed host contract must stop the run.
function slices(file, text) {
  const nodes = [];
  function visit(node) {
    if (!node?.type) return;
    nodes.push(node);
    for (const v of Object.values(node)) {
      if (Array.isArray(v)) v.forEach(visit);
      else if (v?.type && v.type === String(v.type)) visit(v);
    }
  }
  visit(parse(text,{sourceType:'module',plugins:['typescript','jsx']}));
  function one(test) {
    const found = nodes.filter(test);
    assert.equal(found.length, 1, `Expected one ${test} in ${file}`);
    return text.slice(found[0].start, found[0].end);
  }
  const variable = name => one(n => n.type === 'VariableDeclarator' && n.id.name === name);
  if (file.endsWith('ComposerHost.tsx')) {
    const attribute = one(n => n.type === 'JSXAttribute' && n.name.name === 'onSend' && n.value.expression?.type === 'ArrowFunctionExpression');
    const disabled = one(n => n.type === 'JSXAttribute' && n.name.name === 'sendDisabled');
    return `export function primary({props,choices,drafts,key,btwOn,btwActive,followUp,sessionFolder,chatActionUnavailable,isFirstSendPending,sessionCommandOf,composerMode,IS_MOBILE,parseSlashCommand,guestRouteFor}) {
      const ${variable('blocked')};
      return {send: ${attribute.slice(attribute.indexOf('{')+1,-1)}, disabled:()=>(${disabled.slice(disabled.indexOf('{')+1,-1)})};
    }`;
  }
  throw Error(`Unknown slice: ${file}`);
}
function program(file) {
  if (!programs.has(file)) {
    assert.ok(file.startsWith('packages/') && !file.includes('..'));
    const text = fs.readFileSync(path.join(root,file),'utf8');
    files.set(file,SHA(text));
    const src = file===nsh+'app/composer/ComposerHost.tsx' ? slices(file,text) : instrument?.source(file,text)??text;
    const {code} = transformSync(src,{loader:file.endsWith('.tsx')?'tsx':'ts',format:'cjs',target:'es2022',sourcefile:file});
    programs.set(file,new Function('require','module','exports','Date','Math','setTimeout','clearTimeout','requestAnimationFrame','fetch','console','__labObserveValue',`${code}\n//# sourceURL=${file}`));
  }
  return programs.get(file);
}
function clock() {
  let ms=0, index=0, seed=3769;
  const jobs = new Map();
  const now = ()=>1730000000000 + ms;
  const timeout = (fn,delay=0,...args) => {
    jobs.set(++index,{due:ms+Math.max(0,Number(delay)||0), run:()=>fn(...args)});
    return index;
  };
  const cancel = id=>jobs.delete(id);
  class Time extends Date {
    constructor(...args){ super(...(args.length?args:[now()])); }
    static now(){ return now(); }
  }
  const math = Object.create(Math);
  math.random = ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
  return {
    now, get ms(){return ms}, bindings:[Time,math,timeout,cancel,cb=>timeout(()=>cb(ms),16)],
    async advance(at) {
      assert.ok(Number.isSafeInteger(at) && at>=ms,'Non-monotonic time');
      for (let i=0;i<10000;i++) {
        const due = [...jobs].filter(([,t])=>t.due<=at).sort((a,b)=>a[1].due-b[1].due)[0];
        if (!due) {ms=at;return}
        jobs.delete(due[0]); ms=due[1].due;
        await due[1].run();
        await drain();
      }
      throw Error('Timer runaway');
    }
  };
}
const drain = () => new Promise(resolve=>setImmediate(resolve));
function realm(time, ports={}) {
  const loaded = new Map();
  function load(file) {
    if (loaded.has(file)) return loaded.get(file).exports;
    const mod={exports:{}};
    loaded.set(file,mod);
    function resolve(id) {
      if (Object.hasOwn(ports,id)) return ports[id];
      if (['react','zustand','zustand/middleware','zod','path','os','clsx','tailwind-merge','fuse.js'].includes(id)) return dep(id);
      let name = id.startsWith('@/') ? ui+id.slice(2) :
        sdk.test(id) ? 'packages/sdk/src/'+(id.split('/')[2]??'index') :
        id.startsWith('.') ? path.posix.join(path.posix.dirname(file),id) : null;
      if (!name) throw Error(`Unbound ${id} from ${file}`);
      name = name.replace(/\.[jt]s$/,'')+'.ts';
      if (name===web+'dispatch-results/runtime.ts') name=web+'dispatch-results/message.ts';
      return load(name);
    }
    program(file)(resolve,mod,mod.exports,...time.bindings,missing('network'),ports.console??console,instrument?.hit);
    return mod.exports;
  }
  return load;
}
// Strings are immutable. Each child holds only changed keys, including removal tombstones.
function fork(seed={}) {
  const writes = new Map();
  return {
    getItem: key=>writes.has(key)? writes.get(key): Object.hasOwn(seed,key)?seed[key]:null,
    setItem: (key,value)=>{writes.set(key,String(value))},
    removeItem: key=>{writes.set(key,null)},
    get changed(){return writes.size}
  };
}
module.exports={clock,dep,files,fork,realm,SHA,tree,ui,nsh,web,missing,drain,root,base,parse,observe};
