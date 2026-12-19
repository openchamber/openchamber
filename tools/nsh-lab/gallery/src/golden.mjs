import fs from 'node:fs';
import {createHash} from 'node:crypto';

// e48fb08b: 42 sealed NSH observations, each JSON plus its PNG.
export const seal='db3c9b295438487a35ba0394a9755ba8980e91b092653fad92124ddd46383b8a';
export function loadGolden(){
  if(process.env.GALLERY_RECORD!==undefined)throw Error('Recording is disabled. The sealed gallery is read-only.');
  if(!fs.lstatSync('golden').isDirectory())throw Error('Expected a real golden directory');
  const digest=createHash('sha256'),files=new Map();
  for(const name of fs.readdirSync('golden').sort()){
    const file=`golden/${name}`;
    if(!fs.lstatSync(file).isFile())throw Error(`Invalid golden: ${name}`);
    const bytes=fs.readFileSync(file);
    digest.update(name+'\0').update(bytes);
    files.set(name,bytes);
  }
  if(files.size!==84||digest.digest('hex')!==seal)throw Error('Golden seal mismatch');
  return files;
}
