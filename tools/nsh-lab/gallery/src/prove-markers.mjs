import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chrome} from './chrome.mjs';
const c=await chrome();
try{
  const source=fs.readFileSync('src/render-import.mjs','utf8');
  const exercise=Function('c','return '+source.slice(source.indexOf('async function exercise('),source.indexOf('async function observe(')))(c);
  const proof=[];
  for(const n of [2,1,0]){
    await c.evaluate(`document.body.innerHTML='<button data-testid="go">open</button>'+'<div data-testid="final">ok</div>'.repeat(${n});window.clicked=false;document.querySelector("button").onclick=()=>{window.clicked=true;document.body.innerHTML='<div data-testid="final">ok</div>'};true`);
    const recipe={steps:[{press:'go'},{waitFor:'final'}]};
    if(n)await assert.rejects(exercise(recipe),n===2?/Ambiguous/:/already visible/);
    else assert.equal(await exercise(recipe),'final');
    const clicked=await c.evaluate('window.clicked');
    assert.equal(clicked,n===0);
    proof.push({before:n,clicked,accepted:!n});
  }
  console.log(JSON.stringify(proof));
}finally{await c.close()}
