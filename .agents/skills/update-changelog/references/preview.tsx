import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { examples } from './examples.mjs';
import { parseRelease } from '../../../../scripts/changelog/lib.mjs';
import { ReleaseIllustration } from '../../../../packages/ui/src/components/update/ReleaseIllustration';
import { readPresentation } from '../../../../packages/ui/src/components/update/presentation';

const entries = Object.entries(examples);
const file = process.argv[2];
if (file) {
  const draft = parseRelease(readFileSync(file, 'utf8'), file);
  if (!draft.presentation) throw new Error('Add presentation: to the front matter first.');
  entries.unshift(['Draft', JSON.parse(draft.presentation)]);
}
const referencePalettes = [
  { paper: '#171515', ink: '#eeece3', muted: '#8b8a83', accent: '#da702c', tint: '#3a241a' },
  { paper: '#fffdf4', ink: '#32302a', muted: '#6a6962', accent: '#b54f14', tint: '#f9e4d4' },
];
const gallery = referencePalettes.map(({ paper, ink, muted, accent, tint }) => (
  <section key={paper} style={{
    background: paper, color: ink,
    '--surface-background': paper, '--surface-muted-foreground': muted,
    '--primary-base': accent, '--release-tint': tint,
  }}>
    {entries.map(([label, data]) => {
      const presentation = readPresentation(JSON.stringify(data));
      if (!presentation) throw new Error(`Invalid illustration: ${label}`);
      return <div key={label}><span>{label}</span><ReleaseIllustration presentation={presentation} /></div>;
    })}
  </section>
));
console.log(`<!doctype html><meta charset="utf-8"><style>
body{margin:0;display:flex;flex-wrap:wrap;font:13px system-ui}section{flex:1;min-width:310px}
div{display:flex;align-items:center;justify-content:center;gap:12px}span{width:52px}svg{width:220px}
</style>${renderToStaticMarkup(<>{gallery}</>)}`);
