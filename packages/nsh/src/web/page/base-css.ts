export const BASE_CSS = `
.pg{position:absolute;inset:0;white-space:pre-wrap;overflow-wrap:break-word;}
:where(.pg,.pg div,.pg .pg-a){display:flex;flex-direction:column;box-sizing:border-box;border:0 solid;outline:none;}
:where(.pg div,.pg .pg-a){position:relative;flex-shrink:0;}
:where(.pg .flex,.pg .inline-flex){flex-direction:row;}
:where(.pg .pg-a){color:inherit;text-decoration:none;}
:where(.pg .pg-t){display:block;}
:where(.pg .pg-t .pg-t){display:inline;}
:where(.pg .pg-s){display:block;overflow:auto;overscroll-behavior:contain;scrollbar-width:none;touch-action:pan-x pan-y;}
.pg-bar{position:sticky;top:0;left:0;width:100%;height:0;z-index:2147483000;pointer-events:none;overflow-anchor:none;}
.pg-bar>div{position:absolute;top:0;left:0;border-radius:2px;background:rgba(0,0,0,.45);opacity:0;transition:opacity .3s;}
.nsh-dark .pg-bar>div{background:rgba(255,255,255,.55);}
:where(.pg .pg-l,.pg .pg-lb){display:block;}
:where(.pg .pg-le){display:flex;min-height:100%;justify-content:flex-end;}
:where(.pg .pg-ls){overflow-anchor:none;}
:where(.pg .pg-lt){display:contents;}
:where(.pg .pg-lk){z-index:1;}
:where(.pg .pg-lk>.pg-lt){display:block;position:absolute;top:0;left:0;right:0;pointer-events:none;}
:where(.pg .pg-lk>.pg-lt>.pg-lh){position:sticky;pointer-events:auto;}
:where(.pg .pg-in){box-sizing:border-box;border:0;outline:none;background:transparent;padding:0;margin:0;font:inherit;color:inherit;min-width:0;user-select:text;}
:where(.pg .pg-i){overflow:clip;}
.pg-i>img{width:100%;height:100%;object-fit:cover;}
.pg-svg{display:block;width:100%;height:100%;}
`;
