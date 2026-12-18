import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'

const exec = promisify(execFile)
const proof = process.env.NSH_PROOF
const helper = `${proof}/inputs/minute-loop/live_bundle`
const packages = `${proof}/inputs/seal-chat/proofs/ref-ad80162f/node_modules/.bun`
const require = createRequire(import.meta.url)
const babel = name => require(`${packages}/@babel+${name}@7.29.0/node_modules/@babel/${name}`)
const {parse} = babel('parser'), traverse = babel('traverse').default
const parseTSX = src => parse(src,{sourceType:'module',plugins:['jsx','typescript']})
export const sha = text => createHash('sha256').update(text).digest('hex')
export const defaults = ['packages/nsh/src/ui/form-dock.tsx','packages/nsh/src/ui/form-field-control.tsx']

const globals=['undefined','String','Number','Boolean','Math','JSON','Array','Object','Date','console','globalThis','Promise']
function nativeTag(scope,name) {
  const imp=scope.getBinding(name)?.path
  return imp?.isImportSpecifier() && imp.node.imported.name===name &&
    imp.parent.source.value==='nsh' && imp.node.importKind!=='type' && imp.parent.importKind!=='type'
}
function dependencies(root) {
  const names = new Set()
  let unsafe = root.node.async===true || root.isAwaitExpression() || root.isYieldExpression() ||
    root.isMetaProperty() || root.isThisExpression() || root.isAssignmentExpression() || root.isUpdateExpression()
  const calls=[]
  let pureClassCalls=true
  const primitive=p=>{
    if(p.isStringLiteral()||p.isBooleanLiteral()||p.isNumericLiteral()||p.isNullLiteral())return true
    if(p.isConditionalExpression())return primitive(p.get('consequent'))&&primitive(p.get('alternate'))
    if(!p.isIdentifier())return false
    const binding=p.scope.getBinding(p.node.name)
    return binding?.constant && binding.kind==='const'&&binding.path.isVariableDeclarator()&&
      binding.path.get('id').isIdentifier()&&binding.path.get('init').isStringLiteral()
  }
  const collect=p=>{
    calls.push([p.node.start,p.node.end])
    const binding=p.scope.getBinding('cx')?.path
    if(!p.isCallExpression()||p.node.callee.name!=='cx'||!binding?.isImportSpecifier()||
       binding.node.imported.name!=='cx'||binding.parent.source.value!=='./class-names'||
       !p.parentPath.isJSXExpressionContainer()||p.parentPath.parentPath.node.name?.name!=='class'||
       !p.get('arguments').every(primitive))pureClassCalls=false
  }
  const getter=p=>{
    if(!root.isArrowFunctionExpression()||p===root)unsafe=true
  }
  if(root.isMemberExpression()||root.isOptionalMemberExpression())unsafe=true
  if(root.isCallExpression()||root.isOptionalCallExpression()||root.isNewExpression()||root.isTaggedTemplateExpression())collect(root)
  const reference = p => {
    const name = p.node.name
    if (p.isJSXIdentifier() && (name === 'Text' || name === 'View')) {
      if(!nativeTag(p.scope,name))unsafe=true
      return
    }
    const binding = p.scope.getBinding(name)
    if (binding && binding.path.node.start >= root.node.start && binding.path.node.end <= root.node.end) return
    if (!binding) {
      if (!globals.includes(name)) unsafe = true
    } else {
      if (!binding.constant || binding.kind==='let' || binding.kind==='var')unsafe=true
      names.add(name)
    }
  }
  if (root.isReferencedIdentifier()) reference(root)
  root.traverse({
    ReferencedIdentifier:reference,
    ThisExpression(){unsafe=true},
    AssignmentExpression(){unsafe=true},
    UpdateExpression(){unsafe=true},
    Super(){unsafe=true},
    Import(){unsafe=true},
    AwaitExpression(){unsafe=true},
    YieldExpression(){unsafe=true},
    MetaProperty(){unsafe=true},
    CallExpression:collect,
    OptionalCallExpression:collect,
    NewExpression:collect,
    TaggedTemplateExpression:collect,
    MemberExpression:getter,
    OptionalMemberExpression:getter,
    SpreadElement(){unsafe=true},
    JSXSpreadAttribute(){unsafe=true},
    ObjectMethod(){unsafe=true},
    Function(p){if(p.node.async || p.node.generator)unsafe=true},
  })
  const shadowed=globals.some(name=>root.scope.hasOwnBinding(name)||root.scope.getBinding(name))
  return {names:[...names].sort(),unsafe,shadowed,calls,pureClassCalls}
}

// An island replaces only its own NSH child value. Signals and native controls
// around it remain owned by the original component, including the form editor.
export function inspect(file, source) {
  if (!/^packages\/nsh\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.tsx$/.test(file)) throw Error(`Unsupported file ${file}`)
  const ast = parseTSX(source)
  const spans = []
  const taken=new Set()
  traverse(ast,{Identifier(p){taken.add(p.node.name)}})
  const unique=name=>{while(taken.has(name))name+='_';taken.add(name);return name}
  const fn=unique('__f'),args=unique('__args'),reader=unique('__ocLabRead')
  traverse(ast,{
    JSXElement(p) {
      if (p.node.openingElement.name.name!=='Text') return
      if (!nativeTag(p.scope,'Text')) {p.skip();return}
      if (!(p.parentPath.isJSXElement() || p.parentPath.isJSXFragment())) return
      const {start,end} = p.node
      const prev = spans.at(-1)
      const deps = dependencies(p)
      if (prev?.kind==='children' && prev.end===start) {
        prev.parts.push(source.slice(start,end))
        prev.end=end
        prev.names=[...new Set([...prev.names,...deps.names])].sort()
        prev.unsafe ||= deps.unsafe
        prev.calls.push(...deps.calls)
        prev.pureClassCalls &&= deps.pureClassCalls
      } else spans.push({kind:'children',start,end,...deps,parts:[source.slice(start,end)]})
      p.skip()
    },
    JSXAttribute(p) {
      const name = p.node.name.name
      const value = p.get('value')
      if (!value.node) return
      const expression = value.isJSXExpressionContainer() ? value.get('expression') : value
      const handler = /^on[A-Z]/.test(name) && expression.isArrowFunctionExpression()
      if (!handler && !['style','class','accessibilityLabel','placeholder','title'].includes(name)) return
      if (expression.isJSXEmptyExpression()) return
      const {start,end}=value.node
      spans.push({kind:handler?'handler':'prop',name,start,end,...dependencies(expression),expr:expression.isStringLiteral()?JSON.stringify(expression.node.value):source.slice(expression.node.start,expression.node.end)})
      p.skip()
    }
  })
  let staticSource='',instrumented='',at=0
  const prefix=sha(file).slice(0,16)
  for (const [i,s] of spans.entries()) {
    s.calls=s.calls.map(range=>source.slice(...range))
    assert(at<=s.start)
    if (s.parts) s.expr=s.parts.length===1?s.parts[0]:`[${s.parts.join(',')}]`
    s.key=`${prefix}:${i}`
    const before=source.slice(at,s.start)
    staticSource+=before+`\0${s.kind}\0`
    const read=`${reader}("${s.key}",()=>(${s.expr}),${fn}=>${fn}(${s.names.join(',')}))`
    instrumented+=before+(s.unsafe?source.slice(s.start,s.end):s.kind==='handler'?`{(...${args})=>${read}(...${args})}`:`{${read}}`)
    at=s.end
  }
  staticSource+=source.slice(at)
  const rel=path.posix.relative(path.dirname(file),'packages/nsh/__lab_runtime')
  instrumented=`import {read as ${reader}} from "${rel.startsWith('.')?rel:'./'+rel}";\n`+instrumented+source.slice(at)
  return {file,source,staticSource,spans,instrumented,digest:sha(source)}
}

// Reparse one edited island in its captured lexical scope. The surrounding
// source must match byte-for-byte; never trust offsets supplied by a client.
export function incremental(base,previous,source) {
  const old=previous.source
  let pos=0
  while(pos<Math.min(old.length,source.length)&&old.charCodeAt(pos)===source.charCodeAt(pos))pos++
  if(old===source)return previous
  const shift=source.length-old.length
  const i=previous.spans.findIndex(s=>s.start<=pos&&s.end>=pos)
  const span=previous.spans[i]
  if(span && !span.unsafe && !base.spans[i].shadowed && span.end+shift>span.start && source.endsWith(old.slice(span.end))) {
    const fragment=source.slice(span.start,span.end+shift)
    const names=base.spans[i].names
    const params=names.join(',')
    const children=span.kind==='children'
    if(!children && fragment.includes('<'))return inspect(previous.file,source)
    const before=`import {Text} from "nsh"; function __unit(${params}) {return ${children?'<>':`<View ${span.name}=`}`
    const after=children?'</>;}':' />;}'
    try {
      const isolated=inspect(previous.file,before+fragment+after)
      const changed=isolated.spans[0]
      if(changed?.calls.length && span.kind!=='handler')return inspect(previous.file,source)
      if(isolated.spans.length===1 && changed.kind===span.kind && changed.start===before.length &&
         changed.end===before.length+fragment.length && !changed.unsafe) {
        const spans=previous.spans.map((s,j)=>j<i?s:j===i?{
          ...changed,key:span.key,start:span.start,end:span.end+shift
        }:{...s,start:s.start+shift,end:s.end+shift})
        return {file:previous.file,source,staticSource:previous.staticSource,spans,digest:sha(source),incremental:true}
      }
    } catch(e) {
      if(!(e instanceof SyntaxError))throw e
    }
  }
  return inspect(previous.file,source)
}

// Keep the actual compiler's lowered JSX and native imports, dropping only
// its entry-level theme setup. The live realm has already run that setup.
function factory(code) {
  const ast=parse(code,{sourceType:'module'})
  let imports='',value
  for (const node of ast.program.body) {
    if (node.type!=='ImportDeclaration') continue
    assert(['nsh','nsh:rt','nsh/base'].includes(node.source.value))
    for (const s of node.specifiers) {
      const access=s.type==='ImportNamespaceSpecifier'?'':`[${JSON.stringify(s.imported?.name??'default')}]`
      imports+=`const ${s.local.name}=modules.get(${JSON.stringify(node.source.value)})${access};`
    }
  }
  traverse(ast,{CallExpression(p){
    const {callee,arguments:args}=p.node
    if (callee.object?.name==='globalThis' && callee.property?.name==='__ocPatch') {
      assert(!value && args.length===1 && args[0].type==='ArrayExpression')
      value=code.slice(args[0].start,args[0].end)
    }
  }})
  assert(value,'NSH did not emit the patch')
  return `${imports}return ${value};`
}
async function compile(entry,metadata,out) {
  try {
    await exec(helper,[entry,metadata,out],{cwd:path.dirname(entry),timeout:60000,maxBuffer:2**22})
  } catch(e) {
    const message=e.stderr?.match(/plain: (.*)/)?.[1] ?? e.message
    throw Error(message.slice(0,1000))
  }
  return JSON.parse(fs.readFileSync(`${out}/bundle.json`))
}
export class Compiler {
  constructor(root) {
    this.root=root
    this.pkg=`${root}/packages/nsh`
    const cxFile=`${this.pkg}/src/ui/class-names.ts`
    this.trustedClass=fs.existsSync(cxFile)&&sha(fs.readFileSync(cxFile))==='c308a3cd2a0a13a9b057b4814a969f548c61262f79642f6c9a9eded858459815'
    this.metadata=`${this.pkg}/.nsh/rust-describe/description.json`
    this.draftsFile=`${root}/packages/ui/src/components/chat/formDrafts.ts`
    this.originalDrafts=fs.existsSync(this.draftsFile)?fs.readFileSync(this.draftsFile,'utf8'):null
    this.shell=new Map()
    for(const f of ['App.tsx','AppContent.tsx']){
      const file=`${this.pkg}/${f}`
      if(fs.existsSync(file))this.shell.set(file,fs.readFileSync(file,'utf8'))
    }
  }
  async bundle(files,out,hot=true) {
    this.originals??=new Map()
    const dock='packages/nsh/src/ui/form-dock.tsx'
    if(!this.originals.has(dock))this.originals.set(dock,fs.readFileSync(`${this.root}/${dock}`,'utf8'))
    for(const [file,src] of this.originals)if(!files.has(file))fs.writeFileSync(`${this.root}/${file}`,src)
    for(const file of files.keys())if(!this.originals.has(file))this.originals.set(file,fs.readFileSync(`${this.root}/${file}`))
    for(const [file,source] of this.shell){
      const instrumented=source.replace('if (!backgroundLaunch) void startAppConnection();','if (!backgroundLaunch && !globalThis.parent?.__ocWarm) void startAppConnection();')
        .replace('} else showApp();',`} else if(globalThis.parent?.__ocWarm){
          globalThis.parent.__ocRelease=()=>{
            globalThis.parent.__ocWarm=false;
            globalThis.__ocImportDraft?.();
            showApp();
          };
        } else showApp();`)
      fs.writeFileSync(file,hot?instrumented:source)
    }
    if(this.originalDrafts) {
      assert(this.originalDrafts.includes('const formDrafts = new Map<string, FormDraft>()'),'Form draft schema changed')
      fs.writeFileSync(this.draftsFile,this.originalDrafts+(hot?`
// Lab checkpoint. Restore only the pending session and form; FormDock still
// validates the field signature before restoring the values and active step.
globalThis.__ocReadDraft = (sessionID, formID) => {
  for (const [key,draft] of formDrafts) {
    const [runtimeKey,directory,s,f] = key.split("\\u0000");
    if (s === sessionID && f === formID) return {sessionID,formID,directory,runtimeKey,draft};
  }
  return null;
};
globalThis.__ocImportDraft=()=>{
const saved = globalThis.parent?.__ocCheckpoint;
if (saved) {
  saveFormDraft(saved, saved.draft);
  delete globalThis.parent.__ocCheckpoint;
}
};
globalThis.__ocImportDraft();
`:''))
    }
    fs.copyFileSync(new URL('./runtime.ts',import.meta.url),`${this.pkg}/__lab_runtime.ts`)
    for(const [file,record] of files)fs.writeFileSync(`${this.root}/${file}`,hot?(record.instrumented??inspect(file,record.source).instrumented):record.source)
    if(hot){
        const path=`${this.root}/${dock}`
        const code=fs.readFileSync(path,'utf8')
        // A dialog remount can replace every DOM ancestor. Read the actual
        // mounted panel's identity, independently of the retained drafts.
        const line='const currentStep = () => Math.min(step(), lastStep());'
        fs.writeFileSync(path,code.replace(line,`${line}
  const panels = globalThis.__ocPanels ??= new Set();
  const panel = () => [props.testID, props.form.sessionID, props.form.id, shown()[currentStep()]?.key, fieldsSignature()];
  panels.add(panel);
  cleanup(() => panels.delete(panel));`))
    }
    const result=await compile(`${this.pkg}/bundle.tsx`,this.metadata,out)
    for(const file of files.keys())assert(result.watchFiles.includes(`${this.root}/${file}`),`File not bundled: ${file}`)
    return result.bundleMs
  }
  async delta(base,current,next) {
    if (base.staticSource!==next.staticSource) return {reload:'Outside a live JSX boundary'}
    const edits=[]
    for(const [i,s] of next.spans.entries()) {
      const b=base.spans[i]
      if (s.expr===current.spans[i].expr) continue
      if (s.unsafe || b.unsafe || s.names.some(name=>!b.names.includes(name))) return {reload:`Changed lexical scope in ${s.key}`}
      if(s.kind!=='handler' && s.calls.length && !(s.pureClassCalls&&b.pureClassCalls&&this.trustedClass&&
        path.dirname(base.file)==='packages/nsh/src/ui'&&JSON.stringify(s.calls)===JSON.stringify(b.calls)))return {reload:`Render-time calls in ${s.key}`}
      edits.push(`[${JSON.stringify(b.key)},${s.expr===b.expr?'null':`(${b.names.join(',')})=>(${s.expr})`}]`)
    }
    if (!edits.length) return {noop:true}
    const dir=fs.mkdtempSync(`${this.root}/delta-`)
    try {
      fs.writeFileSync(`${dir}/nsh.json`,'{"name":"live","nsh":"=0.9.0"}')
      fs.writeFileSync(`${dir}/patch.tsx`,`import {Text,View} from "nsh"; globalThis.__ocPatch([${edits.join(',')}]);`)
      const result=await compile(`${dir}/patch.tsx`,this.metadata,`${dir}/out`)
      assert.equal(result.chunks.length,0)
      const code=factory(fs.readFileSync(`${dir}/out/bundle.js`,'utf8'))
      return {code,bundleMs:result.bundleMs,cells:edits.length,bytes:Buffer.byteLength(code),hash:sha(code)}
    } finally { fs.rmSync(dir,{recursive:true,force:true}) }
  }
}
