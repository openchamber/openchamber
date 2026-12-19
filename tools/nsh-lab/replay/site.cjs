'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {SHA,tree}=require('./engine.cjs');
const manifestDigest='0cb202f5a060d9f592b271ce840ea976c34296bd534d31c169f1e874a7e05afe';
function verify(site){
  if(!site)return null;
  const manifest=fs.readFileSync(path.join(__dirname,'web-files.sha256'));
  assert.equal(SHA(manifest),manifestDigest,'Unverified web build manifest');
  const files=new Map();
  for(const line of manifest.toString().trimEnd().split('\n')){
    const [,hash,name]=/^([0-9a-f]{64})  \.\/(.+)$/.exec(line);
    files.set(name,hash);
  }
  const count=files.size;
  function walk(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const file=path.join(dir,entry.name),name=path.relative(site,file);
      if(entry.isDirectory()){walk(file);continue}
      assert.ok(entry.isFile()&&files.has(name),`Unexpected site entry: ${name}`);
      assert.equal(SHA(fs.readFileSync(file)),files.get(name),`Wrong site file: ${name}`);
      files.delete(name);
    }
  }
  walk(site);
  assert.equal(files.size,0,`Incomplete site: ${files.keys().next().value}`);
  return {scope:'sealed-base-only',tree,sourceManifest:'4857ccdf04d7a4b0142a80b07a637bfe88ef5fc37fb2a4f2d930bc5f3c3adc92',
    manifestDigest,count,candidateUIVerified:false};
}
module.exports={verify};
