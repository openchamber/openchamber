import { defineCss } from "../base-css";
import type { PagePiece } from "../piece";
import { connectStamps } from "../stamp";

defineCss(":where(.pg) :where(.pg-w){user-select:none;-webkit-user-select:none;overflow-wrap:anywhere;}");

export const stamp: PagePiece = connectStamps;
