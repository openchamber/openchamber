import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const {PNG}=createRequire(import.meta.url)('../../work/node_modules/.bun/pngjs@5.0.0/node_modules/pngjs/lib/png.js');
export const sha=b=>createHash('sha256').update(b).digest('hex');
const hash=/^[a-f0-9]{64}$/;
const name=s=>s===String(s)&&s.length>0&&s.length<=512&&!/[\x00-\x1f]/.test(s);
export const relative=s=>name(s)&&!s.includes('\\')&&!s.includes(':')&&!s.split('/').some(p=>p==='.'||p==='..'||p==='');
export function requireValue(ok,reason){if(!ok)throw Error(reason)}
export function readFile(file,limit){
  const abs=path.resolve(file);
  requireValue(fs.realpathSync(abs)===abs,'symlink rejected');
  const fd=fs.openSync(abs,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{
    const stat=fs.fstatSync(fd);
    requireValue(stat.isFile()&&stat.size>0&&stat.size<=limit,'invalid file size or type');
    const bytes=fs.readFileSync(fd);
    requireValue(bytes.length===stat.size,'changed while reading');
    return bytes;
  }finally{fs.closeSync(fd)}
}
export function image(root,shot,{width,height}){
  requireValue(shot&&name(shot.build)&&Array.isArray(shot.errors),'missing build or errors');
  requireValue(!shot.errors.length,'capture error');
  requireValue(relative(shot.png)&&/\.png$/i.test(shot.png),'unsafe image path');
  requireValue(name(shot.sha256)&&hash.test(shot.sha256),'invalid image digest');
  const bytes=readFile(path.join(root,shot.png),32*1024**2);
  requireValue(sha(bytes)===shot.sha256,'image digest mismatch');
  requireValue(bytes.length>=33&&bytes.subarray(0,16).toString('hex')==='89504e470d0a1a0a0000000d49484452','invalid PNG');
  requireValue(bytes.readUInt32BE(16)===width&&bytes.readUInt32BE(20)===height,'viewport mismatch');
  const frame=PNG.sync.read(bytes,{checkCRC:true});
  requireValue(frame.width===width&&frame.height===height&&frame.data.length===4*width*height,'decoded dimensions mismatch');
  requireValue(Array.isArray(shot.regions)&&shot.regions.length<=10000,'invalid regions');
  for(const r of shot.regions){
    requireValue(name(r.id)&&(r.parent==null||name(r.parent))&&[r.x,r.y,r.width,r.height].every(v=>Number.isFinite(v)&&Math.abs(v)<1e7)&&r.width>=0&&r.height>=0,'invalid region geometry');
    requireValue(r.component==null||relative(r.component),'invalid component');
  }
  return frame.data;
}
export function validate(row){
  requireValue(row.schema===1&&['nsh','react'].includes(row.side)&&['light','dark'].includes(row.theme)&&[row.unit,row.id].every(v=>name(v)&&/^[\w.-]+$/.test(v)),'invalid scene');
  const {width,height}=row.viewport??{};
  requireValue([width,height].every(n=>Number.isInteger(n)&&n>0&&n<=8192)&&width*height<=12000000,'invalid viewport');
  requireValue(Array.isArray(row.changes)&&row.changes.length<=2000,'invalid changes');
  for(const c of row.changes)requireValue(relative(c.path)&&[c.before,c.after].every(v=>name(v)&&hash.test(v))&&c.before!==c.after&&(c.symbol==null||name(c.symbol)),'invalid change');
  const rev=row.reverts??[];
  requireValue(Array.isArray(rev)&&rev.length<=16&&new Set(rev.map(r=>r.path)).size===rev.length&&rev.every(r=>row.changes.some(c=>c.path===r.path)),'invalid reversions');
}
