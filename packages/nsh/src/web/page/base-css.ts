const sheets = [`
.pg{position:absolute;inset:0;line-height:1.5;white-space:pre-wrap;overflow-wrap:break-word;}
:where(.pg,.pg div,.pg .pg-a){display:flex;flex-direction:column;align-content:flex-start;box-sizing:border-box;border:0 solid;outline:none;}
:where(.pg div,.pg .pg-a){position:relative;flex-shrink:0;}
:where(.pg .pg-a){color:inherit;text-decoration:none;}
:where(.pg .pg-t){display:block;overflow-wrap:anywhere;}
:where(.pg .pg-t .pg-t){display:inline;overflow-wrap:inherit;}
:where(.pg .pg-t>div:not(.pg-t)){display:inline-flex;}
:where(.pg .pg-s){display:block;overflow:auto;scrollbar-width:none;touch-action:pan-x pan-y;}
:where(.pg .pg-i){overflow:clip;}
.pg-i>img{width:100%;height:100%;object-fit:cover;}
.pg-svg{display:block;width:100%;height:100%;}
`];

export function defineCss(rules: string): void {
  sheets.push(rules);
}

export const baseCss = (): string => sheets.join("");
