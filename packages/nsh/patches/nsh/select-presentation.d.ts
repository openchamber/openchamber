import "nsh/base";
import type { MenuPresentation } from "nsh/base";

declare module "nsh/base" {
  interface SelectProps {
    presentation?: MenuPresentation;
  }
}
