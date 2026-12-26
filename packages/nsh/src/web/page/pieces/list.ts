import { defineCss } from "../base-css";
import { definePageComponent } from "../components";
import { createList } from "../components/list";
import type { PagePiece } from "../piece";

defineCss(`
:where(.pg) :where(.pg-l),:where(.pg) :where(.pg-lb){display:block;position:relative;}
:where(.pg .pg-le){display:flex;min-height:100%;justify-content:flex-end;}
:where(.pg .pg-ls){overflow-anchor:none;}
:where(.pg .pg-lt){display:contents;}
:where(.pg .pg-lk){position:relative;z-index:1;}
:where(.pg .pg-lk>.pg-lt){display:block;position:absolute;top:0;left:0;right:0;pointer-events:none;}
:where(.pg .pg-lk>.pg-lt>.pg-lh){position:sticky;pointer-events:auto;}
`);

export const list: PagePiece = (kit) => definePageComponent("List", createList(kit));
