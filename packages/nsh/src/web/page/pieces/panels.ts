import { defineCss } from "../base-css";
import type { PagePiece } from "../piece";

defineCss(`
.pg .pg-i>img{display:block;}
:where(.pg) :where(.inset-0)>:where(.flex-1){min-height:0;}
`);

export const panels: PagePiece = () => {};
