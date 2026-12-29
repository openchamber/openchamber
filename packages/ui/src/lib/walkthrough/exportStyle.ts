import { getMarkdownSyntaxVars } from '@/components/chat/markdown/markdownSyntaxVars';
import { getDefaultTheme } from '@/lib/theme/themes';

function palette(dark: boolean) {
  const theme = getDefaultTheme(dark);
  const { surface, primary, markdown, chat, interactive, syntax } = theme.colors;
  const vars = {
    ...getMarkdownSyntaxVars(theme),
    '--paper': surface.background,
    '--ink': surface.foreground,
    '--muted': surface.mutedForeground,
    '--tint': surface.subtle,
    '--surface': surface.elevated,
    '--line': chat?.divider ?? interactive.border,
    '--accent': primary.base,
    '--link': markdown?.link ?? primary.base,
    '--inline': markdown?.inlineCode ?? syntax.base.string,
    '--inline-bg': markdown?.inlineCodeBackground ?? surface.subtle,
    '--code': syntax.base.background,
    '--green': 'var(--md-syntax-inserted)',
    '--red': 'var(--md-syntax-deleted)',
    // Match the row mixes in pierreDiffTint.ts.
    '--add': `color-mix(in lab,var(--code) ${dark ? 90 : 91}%,var(--green))`,
    '--del': `color-mix(in lab,var(--code) ${dark ? 91.5 : 94}%,var(--red))`,
  };
  return Object.entries(vars).map(([name, value]) => `${name}:${value};`).join('');
}

export const HTML_STYLE = `
:root {
  color-scheme: light dark;
  ${palette(false)}
  --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
}
@media screen and (prefers-color-scheme:dark) {:root{${palette(true)}}}
*{box-sizing:border-box;scroll-margin-top:2rem}
body{margin:auto;max-width:74rem;padding:4rem 3rem 8rem;background:var(--paper);color:var(--ink);
  font:16px/1.65 system-ui,sans-serif;overflow-wrap:anywhere;display:grid;grid-template-columns:13rem minmax(0,1fr);gap:clamp(3rem,7vw,7rem)}
a{color:var(--link);text-decoration-thickness:1px;text-underline-offset:.2em}
a:hover{text-decoration-thickness:2px}
nav{position:sticky;top:2rem;max-height:calc(100vh - 4rem);overflow:auto;align-self:start;font-size:.86rem;line-height:1.4}
nav a{display:flex;align-items:baseline;padding:.34rem .25rem;color:var(--muted);text-decoration:none}
nav .brand{align-items:center;gap:.55rem;font-weight:600;font-size:1rem;padding-top:0;margin-bottom:2rem}
.brand svg{color:var(--accent)}
nav .chapter,nav .brand,nav .section{color:var(--ink)}
nav .chapter{margin-top:.6rem;font-weight:550}
nav .section,.label{font:600 .75rem/1.5 system-ui,sans-serif;text-transform:uppercase;letter-spacing:.11em}
nav .section{margin:.5rem 0}
nav a:hover,nav a:focus-visible,.label{color:var(--accent)}
h1,h2,h3{line-height:1.2;text-wrap:balance;letter-spacing:-.025em;margin:0}
h1{font-size:clamp(2rem,4.2vw,3.2rem);font-weight:660;margin:1rem 0 1.6rem;max-width:26ch;letter-spacing:-.042em}
h2{font-size:1.65rem;margin-top:2.5rem}
h3{font-size:1.17rem;font-weight:630;line-height:1.45}
p{max-width:72ch;margin:.7rem 0 1.2rem}
#story p{font-size:1.1rem;line-height:1.75;max-width:67ch}
#story code{background:var(--inline-bg);color:var(--inline);padding:.07em .3em;border-radius:4px;font:.9em var(--mono)}
#code,#other{border-top:1px solid var(--line);margin-top:3rem;padding-top:2rem}
#code p{font-size:1.16rem;line-height:1.55}
#other h2{margin:0 0 1.5rem}
figure{background:var(--surface);margin:1.8rem 0;padding:1.25rem;border-radius:14px;overflow:auto;
  --pele-bg:var(--surface);--pele-fg:var(--ink);--pele-accent:var(--accent);--pele-line:var(--muted);
  --pele-border:var(--muted);--pele-muted:var(--ink);--pele-surface:var(--tint);--pele-surface-alt:var(--surface)}
figure svg{display:block;margin:auto;max-width:100%;height:auto}
article{margin:2rem 0 3rem}
.muted,.num{color:var(--muted)}
.num{font: .85rem var(--mono);display:inline-block;min-width:2em}
h3 .num{color:var(--accent)}
.tag{display:inline-block;margin-inline-start:.75rem;vertical-align:.15em;background:var(--tint);border-radius:5px;
  color:var(--muted);font:550 .78rem/1.6 system-ui,sans-serif;letter-spacing:0;padding:.05rem .45rem}
.obs,.warn{margin:1rem 0 1.35rem;list-style:none;border-inline-start:3px solid var(--line);padding-inline-start:1rem;font-size:.94rem}
.obs li+li{margin-top:.45rem}
.obs .tag{margin:0;padding:0;background:none;color:var(--muted);font-size:inherit;margin-inline-end:.6rem}
.warn{border-color:currentColor;color:var(--accent)}
details{margin:.8rem 0 1.25rem;overflow:hidden;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
details:target{outline:2px solid var(--accent);outline-offset:2px}
summary{cursor:pointer;display:flex;gap:.65rem;align-items:center;padding:.8rem 1rem;background:var(--tint);font:500 .83rem/1.45 var(--mono)}
summary::-webkit-details-marker{display:none}
summary:before{content:"";border:solid var(--muted);border-width:0 1.5px 1.5px 0;width:6px;height:6px;transform:rotate(-45deg);flex:none}
details[open] summary:before{transform:rotate(45deg) translateY(-2px)}
summary:focus-visible{outline:2px solid var(--accent);outline-offset:-3px}
.counts{margin-inline-start:auto;white-space:nowrap;color:var(--red)}
.counts span:first-child{color:var(--green)}
pre{margin:0;overflow:auto;padding:.5rem 0;text-align:left;font:13px/1.6 var(--mono);tab-size:4;background:var(--code);color:var(--md-syntax-foreground)}
pre code{display:block;min-width:max-content;font:inherit}
pre code>span{display:block;padding-inline-end:1rem;min-height:1.6em;white-space:pre}
pre code>span::before{content:attr(data-lines);display:inline-block;white-space:pre;padding:0 1rem;color:var(--muted);user-select:none;-webkit-user-select:none}
pre code>.gap{margin-top:1rem}
.add{background:var(--add)}.del{background:var(--del)}
@media(max-width:900px){
  body{display:block;padding:0 5vw 4rem}
  nav{position:static;display:flex;flex-wrap:wrap;align-items:center;gap:.65rem;margin:0 0 2rem;padding:.9rem 0;border-bottom:1px solid var(--line);max-height:none}
  nav .brand,nav .section{margin:0;padding:0}
  nav .brand{margin-inline-end:auto}
  nav a:not(.brand,.section){display:none}
  figure{padding:1rem .5rem}
  figure svg{max-width:none!important}
  #story p{font-size:1rem}
}
@media print{
  body{display:block;background:white;color:black;padding:0;font-size:11pt}
  nav{display:none}
  details,pre,figure{overflow:visible}
  pre code{min-width:0}
  pre code>span{white-space:pre-wrap;overflow-wrap:anywhere}
  figure svg{max-width:100%!important}
  h1,h2,h3,summary{break-after:avoid}
  figure{break-inside:avoid}
}
`;
