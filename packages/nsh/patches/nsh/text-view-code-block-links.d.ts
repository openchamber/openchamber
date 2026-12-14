import "nsh/base";

declare module "nsh/base" {
  /** A range of a code block's code, in UTF-16 offsets (`codeBlockLinks`). */
  interface TextViewCodeRange {
    /** Where it starts. */
    start: number;
    /** Where it ends (past its last unit). */
    end: number;
  }

  /** The ranges of one code block's code that take presses (`codeBlockLinks`). */
  interface TextViewCodeBlockLinks {
    /** The block's code, as `ref.codeBlocks()` gives it: every block of the document with this code takes the ranges. */
    code: string;
    /** The ranges, in UTF-16 offsets of `code`; ranges out of order, overlapping or off a character boundary are skipped. */
    ranges: TextViewCodeRange[];
  }

  interface TextViewProps {
    /** Ranges of code blocks' code that take presses and report their text through `onCodePress`. Each range is an underlined link that keeps the block's highlighting. */
    codeBlockLinks?: TextViewCodeBlockLinks[];
  }

  interface TextViewRef {
    /** The code of the document's code blocks, each once, in reading order, nested ones included: what the app checks before it makes ranges of some pressable. Absent on an engine without the patch. */
    codeBlocks?: () => Promise<string[]>;
  }
}
