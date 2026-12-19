import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const root=import.meta.dirname
const proof=process.env.NSH_PROOF
const require=createRequire(import.meta.url)
const {parse}=require(`${proof}/inputs/seal-chat/proofs/ref-e48fb08b/node_modules/.bun/@babel+parser@7.29.0/node_modules/@babel/parser`)
const source=JSON.parse(fs.readFileSync(path.join(root,'runtime-manifest.json')))
assert.equal(source.schema,1)
const entries=new Map()
function collect(name){
  const file=path.resolve(root,name)
  assert(file.startsWith(root+'/')&&fs.realpathSync(file)===file,`Non-local runtime file ${name}`)
  const relative=path.relative(root,file)
  if(entries.has(relative))return
  const bytes=fs.readFileSync(file)
  entries.set(relative,createHash('sha256').update(bytes).digest('hex'))
  if(!/\.[cm]?[jt]s$/.test(relative))return
  const tree=parse(bytes.toString(),{sourceType:'module',createImportExpressions:true,plugins:['typescript']})
  function visit(n){
    if(Object(n)!==n)return
    if(['ImportDeclaration','ImportExpression','ExportNamedDeclaration','ExportAllDeclaration'].includes(n.type)&&n.source){
      assert(n.source.type==='StringLiteral',`Unresolved runtime import in ${relative}`)
      const spec=n.source.value
      if(spec.startsWith('.'))collect(path.join(path.dirname(relative),spec))
      else assert(spec.startsWith('node:')||relative==='runtime.ts',`Undeclared package import ${spec}`)
    }
    if(n.type==='NewExpression'&&n.callee.name==='URL'&&n.arguments[0]?.value?.startsWith('.'))
      collect(path.join(path.dirname(relative),n.arguments[0].value))
    if(n.type==='CallExpression'&&n.callee.name==='require'&&n.arguments[0]?.value?.startsWith('.'))
      collect(path.join(path.dirname(relative),n.arguments[0].value))
    for(const child of Object.values(n))visit(child)
  }
  visit(tree.program)
}
for(const name of [source.entry,...source.support])collect(name)
const manifest={schema:source.schema,entry:source.entry,files:[...entries.keys()].sort().map(path=>({path,sha256:entries.get(path)}))}
console.log(JSON.stringify({manifest,identity:createHash('sha256').update(JSON.stringify(manifest)).digest('hex')}))
