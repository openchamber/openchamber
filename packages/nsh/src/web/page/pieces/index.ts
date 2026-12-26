import type { PagePiece } from "../piece";
import { chat } from "./chat";
import { classes } from "./classes";
import { controls } from "./controls";
import { dialog } from "./dialog";
import { events } from "./events";
import { hosts } from "./hosts";
import { input } from "./input";
import { list } from "./list";
import { markdown } from "./markdown";
import { menu } from "./menu";
import { panels } from "./panels";
import { popover } from "./popover";
import { scroll } from "./scroll";
import { settings } from "./settings";
import { sidebar } from "./sidebar";
import { stamp } from "./stamp";
import { styles } from "./styles";
import { tooltip } from "./tooltip";

export const PIECES: readonly PagePiece[] = [
  chat,
  classes,
  controls,
  dialog,
  events,
  hosts,
  input,
  list,
  markdown,
  menu,
  panels,
  popover,
  scroll,
  settings,
  sidebar,
  stamp,
  styles,
  tooltip,
];
