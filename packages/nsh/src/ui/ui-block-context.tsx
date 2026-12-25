import { context } from "nsh";
import { z as zod } from "zod";

import { cx } from "./class-names";
import { MarkdownContent } from "./markdown-renderer";
import { formatNumber } from "./ui-block-kit";
import { Sparkline, type History } from "./ui-block-sparkline";

export const numberSchema = zod.number();
export const display = (value: string | number) => {
  const parsed = numberSchema.safeParse(value);
  return parsed.success ? formatNumber(parsed.data) : String(value);
};

export const DirectoryContext = context<string>("");

export function Markdown(props: { source?: string; class?: string; cardTables?: boolean; tableCell?: typeof historyCell }) {
  const directory = DirectoryContext();
  return () =>
    props.source ? (
      <MarkdownContent content={props.source} singleTilde={false} mode="static" settled directory={directory} className={cx("oc-ui-block-text", props.class)} cardTables={props.cardTables} tableCell={props.tableCell} />
    ) : null;
}
export const StatsRowContext = context<boolean>(false);
const HISTORY_VALUE = "(?:null|-?\\d+(?:\\.\\d+)?(?:e[-+]?\\d+)?)";
export const historyCell = {
  pattern: `\u200B\\[(?:${HISTORY_VALUE}(?:,${HISTORY_VALUE})*)?\\]`,
  values: (source: string): History => (source.slice(2, -1).match(/[^,]+/g) ?? []).map((value) => (value === "null" ? null : Number(value))),
  render: (source: string) => <Sparkline values={historyCell.values(source)} />,
  text: (source: string) => {
    const values = historyCell.values(source);
    return values.some((value) => value !== null) ? values.map((value) => (value === null ? "–" : formatNumber(value))).join(", ") : "–";
  },
};
