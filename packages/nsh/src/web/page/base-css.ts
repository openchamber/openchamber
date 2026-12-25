export const BASE_CSS = `
.pg{position:absolute;inset:0;white-space:pre-wrap;overflow-wrap:break-word;}
:where(.pg,.pg div,.pg .pg-a){display:flex;flex-direction:column;box-sizing:border-box;border:0 solid;outline:none;}
:where(.pg div,.pg .pg-a){position:relative;flex-shrink:0;}
:where(.pg .flex,.pg .inline-flex){flex-direction:row;}
:where(.pg .pg-a){color:inherit;text-decoration:none;}
:where(.pg .pg-t){display:block;}
:where(.pg .pg-t .pg-t){display:inline;}
:where(.pg .pg-s){display:block;overflow:auto;overscroll-behavior:contain;scrollbar-width:none;touch-action:pan-x pan-y;}
:where(.pg .pg-in){box-sizing:border-box;border:0;outline:none;background:transparent;padding:0;margin:0;font:inherit;color:inherit;min-width:0;user-select:text;}
:where(.pg .pg-i){overflow:clip;}
.pg-i>img{width:100%;height:100%;object-fit:cover;}
.pg-svg{display:block;width:100%;height:100%;}
`;
