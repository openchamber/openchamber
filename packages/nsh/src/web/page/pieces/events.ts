import { defineCss } from "../base-css";
import type { PagePiece } from "../piece";

defineCss(`
:where(.nsh-desktop .pg .pg-t){user-select:text;-webkit-user-select:text;}
:where(.pg) :where(.pg-p.pg-t),:where(.pg) :where(.pg-p) :where(.pg-t){user-select:none;-webkit-user-select:none;}
:where(.pg) :where(.pg-sel),:where(.pg) :where(.pg-sel) *{user-select:text;-webkit-user-select:text;}
:where(.pg) :where(.pg-sel) :where(.pg-p),:where(.pg) :where(.pg-sel) :where(.pg-p) :where(.pg-t),:where(.pg) :where(.pg-sel) :where(.pg-p) :where(.pg-i){user-select:none;-webkit-user-select:none;}
:where(.pg) :where(.pg-p.pg-sel),:where(.pg) :where(.pg-p.pg-sel) *,:where(.pg) :where(.pg-p) :where(.pg-sel),:where(.pg) :where(.pg-p) :where(.pg-sel) *{user-select:text;-webkit-user-select:text;}
:where(.pg) :where(.pg-p) :where(.pg-sel) :where(.pg-p:not(.pg-sel)),:where(.pg) :where(.pg-p) :where(.pg-sel) :where(.pg-p:not(.pg-sel)) :where(:is(.pg-t,.pg-i):not(.pg-sel)){user-select:none;-webkit-user-select:none;}
:where(.pg) :where(.pg-sel) :where(.select-none),:where(.pg) :where(.pg-sel) :where(.select-none) *{user-select:none;-webkit-user-select:none;}
:where(.pg) :where(.pg-sel) :where(.select-none) :where(.pg-sel,.select-text),:where(.pg) :where(.pg-sel) :where(.select-none) :where(.pg-sel,.select-text) *{user-select:text;-webkit-user-select:text;}
:where(.pg) :where(.pg-slop),:where(.pg) :where(.pg-slop)>*,:where(.pg) :where(.pg-slop)~*{position:relative;}
.pg-p,.pg .nsh-press,.pg input,.pg textarea{app-region:no-drag;}
.pg-slop::before{content:"";position:absolute;inset:var(--pg-slop);}
`);

export const events: PagePiece = () => {};
