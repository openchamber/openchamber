'use strict';
// Change semantics on a browser DOM while holding pixels constant.
const assert=require('node:assert/strict');
const {state,script}=require('./paths.cjs');
process.chdir(state);
require('./seal.cjs').verifySite('site',false);
const {browser}=require('./browser.cjs'),{serve}=require('./server.cjs');

async function main(){
  const s=await serve(true);
  try{
    const proof=await browser(s.origin,async b=>{
      await b.send('Page.addScriptToEvaluateOnNewDocument',{source:script('semantics.js')});
      await b.send('Page.navigate',{url:s.origin+'/view'});
      await b.until('!!document.body&&!!window.captureAccessibility');
      await b.evaluate(`(()=>{
        const test=document.createElement('input');
        test.id='semantic-proof-control';
        test.type='checkbox';
        test.style.opacity='0';
        const label=document.createElement('label');
        label.id='semantic-proof-label';
        label.textContent='Fixture label';
        label.style.opacity='0';
        test.setAttribute('aria-labelledby',label.id);
        document.body.append(test,label);
        window.semanticProof={test,label,read:()=>captureAccessibility.read(test)};
        return true;
      })()`);
      const read=()=>b.evaluate('semanticProof.read()');
      const shot=async()=>(await b.send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:160,height:100,scale:1}})).data;
      const changes=[
        ['checked','test.checked=true','test.checked=false'],
        ['indeterminate','test.indeterminate=true','test.indeterminate=false'],
        ...['checked','expanded','pressed','selected','disabled','hidden','required','invalid'].map(key=>
          [`aria-${key}`,`test.setAttribute('aria-${key}','true')`,`test.removeAttribute('aria-${key}')`]),
        ['accessible label','label.textContent="Other fixture label"','label.textContent="Fixture label"'],
      ];
      const proof=[];
      for(const [name,mutate,reset] of changes){
        const baseline=await read(),pixels=await shot();
        const apply=code=>b.evaluate(`(()=>{const {test,label}=semanticProof;${code};return true})()`);
        await apply(mutate);
        const changed=await read();
        assert.throws(()=>assert.deepEqual(changed,baseline),{code:'ERR_ASSERTION'});
        assert.equal(await shot(),pixels,`Pixels changed for ${name}`);
        await apply(reset);
        assert.deepEqual(await read(),baseline);
        proof.push({name,comparison:'rejected',pixels:'identical'});
      }
      return proof;
    });
    console.log(JSON.stringify(proof,null,2));
  }finally{s.close()}
}
main().catch(error=>{console.error(error);process.exitCode=2});
