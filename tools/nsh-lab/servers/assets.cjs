const {registerHooks}=require('node:module');
const {fileURLToPath}=require('node:url');
const fs=require('node:fs');
registerHooks({load(url,ctx,next){
  const value=next(url,ctx);
  if(url.startsWith('file:///app/'))fs.appendFileSync('/tmp/modules',fileURLToPath(url)+'\n');
  return value;
}});
