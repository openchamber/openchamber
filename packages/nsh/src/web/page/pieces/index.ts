import type { PagePiece } from "../piece";
import { classes } from "./classes";
import { controls } from "./controls";
import { events } from "./events";
import { hosts } from "./hosts";
import { input } from "./input";
import { list } from "./list";
import { markdown } from "./markdown";
import { popover } from "./popover";
import { scroll } from "./scroll";
import { styles } from "./styles";

export const PIECES: readonly PagePiece[] = [
  classes,
  controls,
  events,
  hosts,
  input,
  list,
  markdown,
  popover,
  scroll,
  styles,
];
