export const MARKDOWN_CSS = `
:where(.md){display:flex;flex-direction:column;gap:11.25px;font-size:15px;line-height:1.7;color:var(--p-foreground);}
:where(.md) :where(p,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,pre,hr,details,table){box-sizing:border-box;margin:0;padding:0;min-width:0;border:0 solid;}
:where(.md)>*,:where(.md) :where(blockquote)>*{flex-shrink:0;}
:where(.md) :where(p,li,blockquote,h1,h2,h3,h4,h5,h6,td,th){unicode-bidi:plaintext;text-align:start;}
:where(.md) :where(p,li,blockquote,h1,h2,h3,h4,h5,h6)[dir]{unicode-bidi:isolate;}
:where(.md) :where([data-align="left"]){text-align:left;}
:where(.md) :where([data-align="center"]){text-align:center;}
:where(.md) :where([data-align="right"]){text-align:right;}
:where(.md) :where(h1,h2,h3,h4,h5,h6){font-weight:600;letter-spacing:-0.012em;font-size:15px;line-height:1.35;margin-top:9.75px;}
:where(.md) :where(h1){font-size:27px;line-height:1.25;letter-spacing:-0.02em;margin-top:18.45px;}
:where(.md) :where(h2){font-size:20px;margin-top:20.75px;}
:where(.md) :where(h3){font-size:17px;margin-top:12.55px;}
:where(.md) :where(h1,h2,h3,h4,h5,h6):where(:first-child){margin-top:0;}
:where(.md) :where(strong){font-weight:600;}
:where(.md) :where(sup,sub){font-size:0.75em;line-height:0;}
:where(.md) :where(small){font-size:13px;}
:where(.md) :where(mark){border-radius:3px;color:inherit;background:color-mix(in srgb,#fde047 40%,transparent);}
:where(.nsh-dark .md) :where(mark){background:color-mix(in srgb,#ca8a04 40%,transparent);}
:where(.md) :where(code,kbd,pre){font-family:var(--md-mono,monospace);direction:ltr;unicode-bidi:isolate;}
:where(.md) :where(kbd){line-height:1;}
:where(.md) :where(.md-c,kbd,.md-cl){font-size:13px;overflow-wrap:break-word;box-decoration-break:clone;-webkit-box-decoration-break:clone;}
:where(.md) :where(.md-c,kbd){border-radius:4px;background:color-mix(in srgb,var(--p-foreground) 6%,transparent);}
:where(.md) :where(.md-c,.md-cl)[data-short]{display:inline-block;max-width:100%;}
:where(.md) :where(.md-cl,.md-cp){cursor:pointer;}
:where(.md) :where(.md-cl,.md-a){color:var(--p-primary);text-decoration-line:underline;text-decoration-thickness:1px;text-decoration-color:color-mix(in srgb,currentColor 40%,transparent);cursor:pointer;}
:where(.md) :where(.md-cp){text-decoration-line:underline;text-underline-offset:2px;}
:where(.md) :where(.md-fr){font-size:0.75em;color:var(--p-primary);cursor:pointer;user-select:none;-webkit-user-select:none;}
.md-fr::before,.md-fl::before{content:attr(data-n);}
:where(.md) :where(ul,ol){display:flex;flex-direction:column;gap:3.75px;list-style-position:outside;}
:where(.md) :where(ul){list-style-type:disc;}
:where(.md) :where(ul[data-depth="1"]){list-style-type:circle;}
:where(.md) :where(ul[data-depth="2"]){list-style-type:square;}
:where(.md) :where(ol){list-style-type:decimal;}
:where(.md) :where(ol ol){list-style-type:lower-alpha;}
:where(.md) :where(ol ol ol){list-style-type:lower-roman;}
:where(.md) :where(li){display:block;padding-inline-start:21px;}
:where(.md) :where(.md-lc){display:list-item;min-width:0;flex-shrink:1;}
.md-lc::marker{color:var(--md-marker,var(--p-muted-foreground));font-variant-numeric:tabular-nums;}
:where(.md) :where(.md-lc>:not(:first-child)){margin-top:10.4px;}
:where(.md) :where(:not(.md-loose)>li>.md-lc>*+ul,:not(.md-loose)>li>.md-lc>*+ol){margin-top:0;}
:where(.md) :where(.md-task){display:flex;flex-direction:row;gap:8px;padding-inline-start:1.5px;}
:where(.md) :where(.md-task>.md-lc){display:block;flex:1 1 0;}
:where(.md) :where(.md-box){display:flex;flex:none;align-items:center;justify-content:center;box-sizing:border-box;width:15px;height:15px;margin-top:5.25px;border:1.5px solid var(--p-muted-foreground);border-radius:4px;user-select:none;}
:where(.md) :where(.md-box[aria-checked="true"]){background:var(--p-primary);border-color:var(--p-primary);}
:where(.md) :where(.md-tick){box-sizing:border-box;width:4.5px;height:8px;margin-bottom:1.5px;border:0 solid rgb(0 0 0/0.75);border-right-width:1.5px;border-bottom-width:1.5px;transform:rotate(45deg);}
.md-check::before{content:"\\2713"/"";font-size:11px;line-height:13px;font-weight:700;color:var(--p-primary-foreground);}
:where(.md) :where(blockquote){display:flex;flex-direction:column;gap:10.4px;border-inline-start:2px solid color-mix(in srgb,var(--p-foreground) 20%,transparent);padding-inline-start:13.5px;color:color-mix(in srgb,var(--p-foreground) 80%,transparent);}
:where(.md) :where(.md-al){color:inherit;}
:where(.md) :where(.md-ai){display:flex;align-items:center;justify-content:center;width:16px;height:16px;border:1.5px solid currentColor;border-radius:999px;font-size:10px;line-height:12px;font-weight:700;user-select:none;}
.md-ai::before{content:attr(data-glyph)/"";}
:where(.md) :where(hr){border-top:1px solid color-mix(in srgb,var(--p-foreground) 20%,transparent);margin-block:12.75px;}
:where(.md) :where(details){display:block;}
:where(.md) :where(summary){display:flex;flex-direction:row;align-items:baseline;gap:6px;list-style:none;cursor:pointer;overflow-wrap:anywhere;border-radius:4px;}
.md summary::-webkit-details-marker{display:none;}
:where(.md) :where(.md-sm){display:inline-flex;flex-shrink:0;align-self:flex-start;margin-top:0.25em;user-select:none;}
.md details[open]>summary>.md-sm{transform:rotate(90deg);}
.md details:dir(rtl)[open]>summary>.md-sm{transform:rotate(-90deg);}
.md summary>.md-sn>:is(h1,h2,h3,h4,h5,h6){display:inline;margin:0;}
.md summary:has(>.md-sn>:is(h1,h2,h3,h4,h5,h6)){align-items:center;}
.md summary:has(>.md-sn>:is(h1,h2,h3,h4,h5,h6))>.md-sm{align-self:center;margin-top:0;}
:where(.md) :where(.md-sn){flex:1 1 0;min-width:0;}
:where(.md) :where(.md-db){gap:10.4px;margin-top:10.4px;}
:where(.md) :where(.md-im){display:flex;flex-direction:column;align-items:flex-start;}
:where(.md) :where(td.md-im,th.md-im){display:table-cell;}
:where(.md) :where(.md-ct){display:block;}
:where(.md) :where(td,th)>:where(details){margin-block:12px;}
:where(.md) :where(td,th)>details~:where(:not(details)){margin-block:10.4px;}
:where(.md) :where(td,th)>details~p:last-child{margin-bottom:0;}
:where(.md) :where(.md-in>div){display:inline-flex;vertical-align:middle;max-width:100%;}
:where(.md) :where(.md-pic>div){vertical-align:top;}
:where(.md) :where(.md-pic>div:not(:has(img,video))){vertical-align:text-bottom;margin-bottom:-2px;}
:where(.md) :where(.md-im .md-in){display:block;max-width:100%;}
:where(.md) :where(.md-im .md-in>div){display:flex;margin-bottom:0;}
:where(.md) :where(.md-code){border:1px solid var(--p-border);border-radius:8px;background:var(--p-muted);font-size:13px;line-height:1.6;overflow:clip;}
:where(.md) :where(.md-ch){flex-direction:row;align-items:center;user-select:none;-webkit-user-select:none;}
:where(.md) :where(.md-gap){flex:1 1 0;}
:where(.md) :where(.md-cas,.md-cb){flex-direction:row;align-items:center;gap:2px;}
:where(.md) :where(.md-cs){display:block;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior-x:contain;}
:where(.md) :where(.md-cc){display:block;width:max-content;min-width:100%;padding:14px 16px;white-space:pre;tab-size:inherit;}
:where(.md) :where(.md-cc code){display:block;font-size:inherit;}
:where(.md) :where([data-wrap="true"]>.md-cs>.md-cc){width:auto;white-space:pre-wrap;overflow-wrap:anywhere;}
:where(.md) :where(.md-ln){display:block;}
:where(.md) :where(.md-cn){counter-reset:md-line;padding-inline-start:2.75rem;}
.md-cn>.md-ln{counter-increment:md-line;}
.md-cn>.md-ln::before{content:counter(md-line)/"";float:left;box-sizing:border-box;width:2rem;margin-inline-start:-2.75rem;padding-inline-end:calc(0.75rem + 1px);color:var(--md-number,var(--p-muted-foreground));font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap;user-select:none;}
:where(.md) :where(.md-math){direction:ltr;align-items:center;overflow-x:auto;}
.md-f[data-waits]{visibility:hidden;}
:where(div.md-f){display:block;align-content:normal;}
.md-fo{display:block;margin-block:1em;}
:is(.md,.md blockquote,.md .md-db)>*+p[data-formula-first]{margin-top:-10.4px;}
:is(.md,.md blockquote,.md .md-db)>p[data-formula-last]:not(:last-child){margin-bottom:-10.4px;}
:is(.md,.md blockquote,.md .md-db)>p[data-formula-last]+p[data-formula-first]{margin-top:-1em;}
:where(.katex),:where(.katex-display),:where(.katex) *{box-sizing:border-box;margin:0;padding:0;border:0 solid;}
.katex{direction:ltr;unicode-bidi:isolate;text-align:start;white-space:normal;color:var(--p-foreground);}
.katex-error{color:var(--p-destructive);}
.md .katex-mathml,.md .katex-mathml *{user-select:none;-webkit-user-select:none;}
.md>.md-f>.katex-display{margin:0;}
.md :is(blockquote,.md-db)>.md-f>.katex-display{margin:calc(1em - 10.4px) 0;}
.md .katex-display{direction:ltr;max-width:100%;overflow-x:auto;overflow-y:hidden;padding-block:0.25em;}
.md .katex-display>.katex{width:max-content;min-width:100%;text-align:center;}
.md .katex-display::-webkit-scrollbar{width:10px;height:10px;background:transparent;-webkit-appearance:none;}
.md .katex-display::-webkit-scrollbar-thumb{background:oklch(0.6 0.02 80/0.18);border-radius:6px;border:2px solid transparent;background-clip:padding-box;}
.md .katex-display::-webkit-scrollbar-thumb:hover{background:oklch(0.6 0.02 80/0.36);background-clip:padding-box;}
:where(.md) :where(.md-tw){max-width:100%;align-self:flex-start;font-size:14px;line-height:1.55;unicode-bidi:isolate;}
:where(.md) :where(.md-ta){flex-direction:row;align-items:flex-start;justify-content:flex-end;gap:4px;user-select:none;-webkit-user-select:none;}
:where(.md) :where(.md-ts){display:block;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;border:1px solid var(--p-border);}
:where(.md) :where(.md-ts>table){border-collapse:collapse;border-spacing:0;font-size:inherit;line-height:inherit;white-space:normal;}
:where(.md) :where(thead){background:var(--p-muted);}
:where(.md) :where(th,td){box-sizing:border-box;padding:8px 12px;vertical-align:middle;overflow-wrap:anywhere;font-weight:inherit;border:0 solid var(--p-border);border-inline-end-width:1px;border-bottom-width:1px;}
:where(.md) :where(th){font-weight:600;overflow-wrap:normal;font-size:13px;color:var(--p-muted-foreground);}
:where(.md) :where(tr>:is(td,th):last-child){border-inline-end-width:0;}
:where(.md) :where(tbody>tr:last-child>td,thead:last-child>tr>th){border-bottom-width:0;}
.md table[data-layout="fixed"]{table-layout:fixed;}
.md table[data-layout="natural"]{width:max-content;table-layout:auto;}
.md table[data-layout="natural"] :is(td,th){white-space:nowrap;}
.md table[data-layout="natural"]:has(>tbody>tr)>thead{display:none;}
.md [data-wrap="false"]>.md-ts>table[data-layout="pending"]{width:max-content;}
.md [data-wrap="true"]>.md-ts>table[data-layout="pending"] :is(td,th){min-width:120px;}
.md table .md-c{white-space:nowrap;}
.md table[data-layout="fixed"] [data-capped] .md-c{white-space:normal;overflow-wrap:anywhere;}
:where(.md) :where(.md-hold){display:block;position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;contain:layout style;}
:where(.md) :where(.md-fns){gap:4px;font-size:13px;line-height:1.6;color:var(--p-muted-foreground);}
:where(.md) :where(.md-fn){flex-direction:row;gap:6px;}
:where(.md) :where(.md-fl){user-select:none;-webkit-user-select:none;}
:where(.md) :where(.md-fb){flex:1 1 0;min-width:0;gap:4px;}
:where(.md.md-off),:where(.md.md-off) *{user-select:none;-webkit-user-select:none;}
:where(.md.md-on),:where(.md.md-on) *{user-select:text;-webkit-user-select:text;}
:where(.md.md-on) :where(.md-ch,.md-ch *,.md-ta,.md-ta *,.md-box,.md-ai,.md-fr,.md-fl){user-select:none;-webkit-user-select:none;}
:where(.md) :where(.md-ui){margin-block:-10.4px;}
:where(.md) :where(.md-ui.md-first){margin-top:-12px;}
:where(.md) :where(.md-ui.md-last){margin-bottom:-12px;}
:where(.md.md-chat) :where(.md-task){padding-inline-start:0;}
:where(.md.md-chat) :where(.md-ol){padding-inline-start:28px;}
:where(.md.md-chat) :where(.md-ul){padding-inline-start:20px;}
:where(.md.md-folded){gap:0;}
:where(.md.md-folded) :where(.md-code){border-width:0;background:transparent;border-radius:0;}
.md.md-folded .md-cc{padding:0;}
.md.md-folded>*{margin-block:0;}
.md.md-clamped :is(p,h1,h2,h3,h4,h5,h6){display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden;}
.md.md-clamped :is(p,h1,h2,h3,h4,h5,h6):first-child{-webkit-line-clamp:2;}
.md::highlight(md-chat),.md ::highlight(md-chat){background-color:color-mix(in srgb,var(--p-primary) 30%,transparent);}
.md::highlight(md-chat-now),.md ::highlight(md-chat-now){background-color:var(--p-primary);color:var(--p-primary-foreground);}
.md::highlight(md-find),.md ::highlight(md-find){background-color:color-mix(in srgb,var(--p-status-warning) 30%,transparent);color:var(--p-surface-foreground);}
.md::highlight(md-find-now),.md ::highlight(md-find-now){background-color:color-mix(in srgb,var(--p-status-warning) 60%,transparent);color:var(--p-surface-foreground);}
.md::highlight(md-quiet-now),.md ::highlight(md-quiet-now){color:var(--p-foreground);}
`;
