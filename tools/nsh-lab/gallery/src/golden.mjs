import fs from 'node:fs';
import {createHash} from 'node:crypto';

// ad80162f: 42 sealed NSH observations, each JSON plus its PNG.
export const seal='0c191967809a1112a57493bdf541ee6745f6c660625ee28547bc1d3e23adb9f4';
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
