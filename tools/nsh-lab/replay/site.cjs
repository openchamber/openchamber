'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {SHA,tree}=require('./engine.cjs');
const manifestDigest='ab629b80a10086afbe0e496ee65cee15cc13fa2590423662a1f001f28af2f5f4';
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
  return {scope:'sealed-base-only',tree,sourceManifest:'9ce5351f41e2bb458731af5a9ec4f617d7a5f43e8a6bbb0046581fec2ee8c6c6',
    manifestDigest,count,candidateUIVerified:false};
}
module.exports={verify};
