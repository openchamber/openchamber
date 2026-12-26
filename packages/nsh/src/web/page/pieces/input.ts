import { defineCss } from "../base-css";
import { createInput } from "../components/input";
import { definePageElement } from "../elements";
import type { PagePiece } from "../piece";

defineCss(`
.pg-f{display:contents;}
.pg-in{position:relative;display:block;box-sizing:border-box;flex-shrink:0;min-width:0;field-sizing:content;}
textarea.pg-in.flex-1{flex-basis:auto;}
.pg-in::placeholder{opacity:1;}
:where(.pg) :where(.pg-in) :where(div){display:block;position:static;}
`);

export const input: PagePiece = (kit) => {
  definePageElement("input", createInput(kit));
};
