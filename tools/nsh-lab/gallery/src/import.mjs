import fs from 'node:fs';
import {select} from './discover.mjs';
const [box,...args]=process.argv.slice(2);
const selection=select(args);
fs.writeFileSync(box+'/selection.json',JSON.stringify(selection));
fs.writeFileSync(process.env.GALLERY_IMPORT_OUT+'/sources.json',JSON.stringify(selection.map(({states,...g})=>g),null,2));
