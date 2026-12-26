import { defineCss } from "../base-css";
import type { PagePiece } from "../piece";

defineCss(`
:where(.nsh-desktop .pg .pg-t,.pg .pg-sel,.pg .pg-sel *){user-select:text;-webkit-user-select:text;}
:where(.pg .pg-p.pg-t,.pg .pg-p .pg-t){user-select:none;-webkit-user-select:none;}
:where(.pg .pg-slop,.pg .pg-slop>*,.pg .pg-slop~*){position:relative;}
.pg-p,.pg .nsh-press,.pg input,.pg textarea{app-region:no-drag;}
.pg-slop::before{content:"";position:absolute;inset:var(--pg-slop);}
`);

export const events: PagePiece = () => {};
