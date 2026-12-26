import { defineCss } from "../base-css";
import { definePageComponent } from "../components";
import type { PagePiece } from "../piece";
import { createScrollbar } from "../scrollbar";

defineCss(`
.pg .pg-s.overflow-hidden{overflow:auto;}
.pg-bar{position:sticky;top:0;left:0;width:100%;height:0;z-index:2147483000;pointer-events:none;overflow-anchor:none;}
.pg-bar>div{position:absolute;top:0;left:0;border-radius:2px;background:rgba(0,0,0,.45);opacity:0;transition:opacity .3s;}
.nsh-dark .pg-bar>div{background:rgba(255,255,255,.55);}
`);

export const scroll: PagePiece = ({ seam, element, prop, observe }) => definePageComponent("Scrollbar", createScrollbar(seam, element, prop, observe));
