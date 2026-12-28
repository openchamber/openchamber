import "nsh/base";
import type { StyleProp, TextStyle } from "nsh";

declare module "nsh/base" {
  interface TextViewImage {
    ownBlock?: boolean;
  }

  interface TextViewClasses {
    ownImage?: string | null;
    ownImageAfterHeading?: string | null;
    ownImageAfterOwnImage?: string | null;
  }

  interface TextViewStyles {
    ownImage?: StyleProp<TextStyle> | null;
    ownImageAfterHeading?: StyleProp<TextStyle> | null;
    ownImageAfterOwnImage?: StyleProp<TextStyle> | null;
  }
}
