import assert from 'node:assert/strict'
import {inspect,incremental,defaults} from './compiler.mjs'

export async function checkCompiler(compiler) {
  const file=defaults[0]
  const pair=src=>inspect(file,`import {Text,View} from "nsh";${src}`)
  const space=pair('function X(){return <View><Text>A</Text> <Text>B</Text></View>}')
  assert.equal(space.spans.length,2)
  assert.equal(space.source.slice(space.spans[0].end,space.spans[1].start),' ')
  assert(space.instrumented.includes('} {'))
  const shadow=pair('function X(Text){return <View><Text>A</Text></View>}')
  assert.equal(shadow.spans.length,0)
  const mutable=pair('let label="old"; function X(){return <View onPress={async()=>{await Promise.resolve();return label}}/>}')
  const refused=await compiler.delta(mutable,mutable,incremental(mutable,mutable,mutable.source.replace('return label','return label+"!"')))
  assert(refused.reload)
  const names=pair('function X(__f,__args,__ocLabRead){return <View onPress={()=>__f(__args,__ocLabRead)}/>} ')
  const edited=incremental(names,names,names.source.replace('__f(__args,__ocLabRead)','__f(__ocLabRead,__args)'))
  const {code}=await compiler.delta(names,names,edited)
  assert(code)
  const [[key,replacement]]=new Function('modules',code)(new Map([['nsh:rt',{}]]))
  // Exercise the generated wrapper, including names visible to both nested functions.
  const attr=names.instrumented.match(/onPress=\{(.+)\}\/>/)[1]
  const reader=names.instrumented.match(/read as (\w+)/)[1]
  const construct=new Function(reader,'__f','__args','__ocLabRead',`return ${attr}`)
  const original=construct((id,f)=>f(),(...xs)=>xs,'a','b')
  assert.deepEqual(original('event'),['a','b'])
  const swapped=construct((id,f,apply)=>{assert.equal(id,key);return apply(replacement)},(...xs)=>xs,'a','b')
  assert.deepEqual(swapped('event'),['b','a'])
  const broken=names.source.replace('__f(__args,__ocLabRead)','__f(__args,')
  assert.throws(()=>incremental(names,names,broken),SyntaxError)
  for(const original of [
    pair('function X(Text){return <View onPress={()=>null}/>}'),
    inspect(file,'import {View} from "nsh";function X(){return <View onPress={()=>null}/>}'),
  ]){
    const replacement=incremental(original,original,original.source.replace('null','<Text>A</Text>'))
    assert((await compiler.delta(original,original,replacement)).reload)
  }
  for(const src of [
    'function X(){return <View onPress={()=>new.target?.name}/>} ',
    'async function X(get){return <View title={await get()}/>} ',
    'function* X(){return <View title={yield 1}/>} ',
  ])assert(pair(src).spans[0].unsafe)
  const write=pair('function X(draft){return <View title={draft.label}/>} ')
  const sideEffect=incremental(write,write,write.source.replace('draft.label','(draft.set("bad"),draft.fail())'))
  assert((await compiler.delta(write,write,sideEffect)).reload)
  const getter=pair('function X(draft){return <View title={false ? draft.erase : "safe"}/>}')
  const reached=incremental(getter,getter,getter.source.replace('false','true'))
  assert((await compiler.delta(getter,getter,reached)).reload)
  const call=pair('function X(title){return <View><Text>{title()}</Text></View>}')
  const kept=incremental(call,call,call.source.replace('{title()}','{"B: "+title()}'))
  assert((await compiler.delta(call,call,kept)).code)
  const added=incremental(call,call,call.source.replace('{title()}','{title()+title(1)}'))
  assert((await compiler.delta(call,call,added)).reload)
  const classes=pair('import {cx} from "./class-names";function X(classes){return <View><Text class={cx(classes)}>A</Text></View>}')
  const changed=incremental(classes,classes,classes.source.replace('>A<','>B<'))
  assert((await compiler.delta(classes,classes,changed)).code)
  return {whitespace:true,shadow:true,async:true,uniqueNames:true,syntax:true,tagScope:true,lexical:true,sideEffect:true}
}
