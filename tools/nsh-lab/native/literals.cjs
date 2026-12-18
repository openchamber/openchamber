// Permit only direct JSX Text children and inline View/Text color constants.
// The parser positions are UTF-16 indices, so splice the original JS strings here.
const {parse}=require(process.argv[2])
const [prior,next]=JSON.parse(require("fs").readFileSync(0,"utf8"))
const random=require("crypto").randomBytes
function fields(source) {
  const ast=parse(source,{sourceType:"module",plugins:["typescript","jsx"]})
  const slots=[]
  function visit(node) {
    if (!(node instanceof Object)) return
    if (node.type==="JSXElement") {
      const tag=node.openingElement.name.name
      if (tag==="Text" && node.children.length===1 && node.children[0].type==="JSXText") {
        const text=node.children[0]
        if (/^[A-Za-z0-9][ A-Za-z0-9.!?:_-]{3,89}[A-Za-z0-9.!?:_-]$/.test(text.value)
          && source.slice(text.start,text.end)===text.value) slots.push(text)
      }
      if (tag==="Text" || tag==="View") for (const attr of node.openingElement.attributes) {
        if (attr.name?.name!=="style" || attr.value?.expression?.type!=="ObjectExpression") continue
        for (const prop of attr.value.expression.properties) {
          if (prop.type!=="ObjectProperty" || prop.computed || !["backgroundColor","color"].includes(prop.key.name)) continue
          if (prop.value.type==="StringLiteral" && /^"#[a-fA-F0-9]{6}"$/.test(source.slice(prop.value.start,prop.value.end))) slots.push(prop.value)
        }
      }
    }
    for (const key of Object.keys(node)) if (!["loc","extra","comments","tokens"].includes(key)) visit(node[key])
  }
  visit(ast.program)
  let template=source
  slots.sort((a,b)=>b.start-a.start)
  for (const s of slots) template=template.slice(0,s.start)+"\x00"+template.slice(s.end)
  return [template,slots]
}
const [a,x]=fields(prior)
if (next===null) {
  let probe=prior
  const slots=x.map((s,i)=>{
    const color=s.type==="StringLiteral"
    const token=color ? "#"+random(3).toString("hex") : "Probe"+random(12).toString("hex")
    probe=probe.slice(0,s.start)+(color?JSON.stringify(token):token)+probe.slice(s.end)
    return [i,s.value,token]
  })
  console.log(JSON.stringify({probe,slots}))
} else {
  const [b,y]=fields(next)
  const same=a===b && !prior.includes("\x00") && !next.includes("\x00") &&
    x.length===y.length && x.every((s,i)=>s.type===y[i].type)
  console.log(JSON.stringify(same?x.map((s,i)=>[i,s.value,y[i].value]).filter(([,v,w])=>v!==w):null))
}
