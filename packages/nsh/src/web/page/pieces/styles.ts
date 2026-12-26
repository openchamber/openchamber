import { createAnimated } from "../animated";
import { defineCss } from "../base-css";
import { createLooks } from "../look-styles";
import { PageHost } from "../page-host";
import type { PagePiece } from "../piece";

defineCss(`
:where(.pg){color:var(--p-foreground);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;}
[data-touch="box-none"]{pointer-events:none;}
:where([data-touch="box-none"]>*){pointer-events:auto;}
[data-touch="box-only"]>*{pointer-events:none;}
:where(.pg .pg-i){object-fit:cover;}
.pg .pg-i>img{object-fit:inherit;object-position:inherit;}
.pg-mask{width:100%;height:100%;background:currentColor;mask:var(--pg-mask) center/contain no-repeat;}
`);

export const styles: PagePiece = ({ seam }) => {
  createAnimated(seam, PageHost);
  createLooks(seam);
};
