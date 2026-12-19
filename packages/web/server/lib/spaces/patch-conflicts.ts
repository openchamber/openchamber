import { createReadStream } from 'node:fs';

import { patchLinePath } from '../git/patch-paths.js';

export async function conflictedPaths(patch: string) {
  const paths: string[] = [];
  let file = '';
  let header = false;
  const scan = (text: string) => {
    if (text.startsWith('diff --git ')) {
      file = '';
      header = true;
    } else if (text.startsWith('@@ ')) header = false;
    const name = header && text.startsWith('+++ ') ? patchLinePath(text) : null;
    if (name?.startsWith('b/')) file = name.slice('b/'.length);
    else if (!header && file !== '' && text.startsWith('+<<<<<<< ')) {
      paths.push(file);
      file = '';
    }
  };
  let pending = '';
  for await (const chunk of createReadStream(patch, { encoding: 'utf8' })) {
    const [first = '', ...rest] = String(chunk).split('\n');
    pending += first;
    for (const part of rest) {
      scan(pending);
      pending = part;
    }
  }
  scan(pending);
  return paths;
}
