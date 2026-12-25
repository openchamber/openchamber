import { defineControls } from "../components/controls";
import { definePageElement } from "../elements";
import type { PagePiece } from "../piece";

export const controls: PagePiece = (kit) => {
  definePageElement("link", () => kit.make("link", "a", "pg-a"));
  defineControls(kit);
};
