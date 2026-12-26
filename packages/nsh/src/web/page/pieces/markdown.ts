import { defineCss } from "../base-css";
import { createMarkdownPiece } from "../markdown";
import { MARKDOWN_CSS } from "../markdown/css";
import type { PagePiece } from "../piece";

defineCss(MARKDOWN_CSS);

export const markdown: PagePiece = createMarkdownPiece;
