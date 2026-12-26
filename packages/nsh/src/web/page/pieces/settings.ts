import { defineCss } from "../base-css";
import { fieldsOf } from "../guards";
import type { PagePiece } from "../piece";
import { attribute, defineProps, setProp } from "../props";
import { defineUncopiedProps } from "../template";

const ROLE_OF_TAG = new Map([["li", "listitem"], ["ul", "list"], ["p", "paragraph"], ["blockquote", "blockquote"]]);

defineCss(`
@media (pointer:fine){.pg [data-browser-bar]{scrollbar-width:thin;}}
`);

defineUncopiedProps("web", "browserScrollbar");

export const settings: PagePiece = () => defineProps({
  web(element, value) {
    const role = ROLE_OF_TAG.get(String(fieldsOf(value).element));
    if (role && !element.$page!.role) setProp(element, "role", role);
  },
  browserScrollbar(element, value) {
    attribute(element, "data-browser-bar", value === true);
    setProp(element, "scrollbar", value !== true);
  },
});
