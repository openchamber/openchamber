import { defineCss } from "../base-css";
import type { PagePiece } from "../piece";

defineCss(`
.pg{isolation:isolate;}
:where(.pg)>:where(.flex-1),:where(.pg)>:where(.flex-1)>:where(.flex-1),:where(.pg)>:where(.flex-1)>:where(.flex-1)>:where(.flex-1),:where(.pg)>:where(.flex-1)>:where(.flex-1)>:where(.flex-1)>:where(.flex-1){min-height:0;}
.pg-over{pointer-events:none;}
:where(.pg-over)>*{pointer-events:auto;}
.pg div:not([class],#app):has(>.hidden[aria-haspopup="menu"]:only-child){display:none;}
`);

export const sidebar: PagePiece = () => {};
