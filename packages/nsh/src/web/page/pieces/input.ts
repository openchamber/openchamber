import { defineCss } from "../base-css";
import { definePageElement } from "../elements";
import type { PagePiece } from "../piece";

defineCss(`
:where(.pg .pg-in){box-sizing:border-box;border:0;outline:none;background:transparent;padding:0;margin:0;font:inherit;color:inherit;min-width:0;user-select:text;}
`);

export const input: PagePiece = (kit) => {
  definePageElement("input", () => kit.make("input", "input", "pg-in"));
};
