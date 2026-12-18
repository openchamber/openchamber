'use strict';
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function command(file,args){
  return execFileSync(file,args,{encoding:'utf8',env:{...process.env,LC_ALL:'C'},stdio:['ignore','pipe','ignore']}).trim();
}
function environment(site='site'){
  const {chrome}=require('./paths.cjs');
  const files=[...new Set(command('fc-list',['--format','%{file}\n']).split('\n'))].sort();
  const fonts=files.map(file=>[file,digest(fs.readFileSync(file))]);
  return {platform:process.platform,arch:process.arch,kernel:os.release(),node:process.version,
    chrome:command(chrome,['--version']),chromeSha256:digest(fs.readFileSync(chrome)),
    cssFontFiles:['assets','fonts'].flatMap(dir=>{
      const root=site+'/'+dir;
      return fs.existsSync(root)?fs.readdirSync(root,{recursive:true}).filter(file=>/\.(woff2?|ttf|otf)$/.test(file)).map(file=>dir==='assets'?file:`fonts/${file}`):[];
    }).sort(),
    systemFonts:{count:fonts.length,sha256:digest(JSON.stringify(fonts))}};
}
module.exports={environment};
