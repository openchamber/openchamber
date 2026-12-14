import "nsh/base";
import type { Modifiers, StyleProp, TextStyle } from "nsh";

declare module "nsh/base" {
  /** A press on code in a `TextView` (`onCodePress`). */
  interface TextViewCodePressEvent {
    /** The inline code or the text of the entire pressed code block range. */
    code: string;
    /** The modifier keys held when the press began: none when the keyboard or an assistive technology pressed it. */
    modifiers: Modifiers;
  }

  interface TextViewClasses {
    /** Code in text that takes presses (`pressableCodes`), in place of `code`: monospace, in the theme's link color, underlined. */
    codeLink?: string | null;
  }

  interface TextViewStyles {
    /** Code in text that takes presses (`pressableCodes`), in place of `code`. */
    codeLink?: StyleProp<TextStyle> | null;
  }

  interface TextViewProps {
    /** Code in text that takes presses: a span of code whose text is one of these, outside links, reads as a link, shows the pointing hand, is drawn as the `codeLink` part, and reports its presses (`onCodePress`). Code inside a link stays the link's; other code takes no presses. */
    pressableCodes?: string[];
    /** A pressable inline code span or code block range was pressed. */
    onCodePress?: (event: TextViewCodePressEvent) => void;
  }

  interface TextViewRef {
    /** The code in the document's text, each once, in reading order (its footnotes' after its blocks'), without code in links or code blocks: what the app checks before it makes some of it pressable. Absent on an engine without the patch. */
    inlineCodes?: () => Promise<string[]>;
  }
}
