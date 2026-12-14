import { Text } from "nsh";
import type { ChatQuoteExcerpt } from '@/lib/messages/quoteDisplayText';

export type ChatQuoteBodyProps = {
  excerpt: ChatQuoteExcerpt;
  testID?: string;
};

export function ChatQuoteBody(props: ChatQuoteBodyProps) {
  return () => {
    const { excerpt } = props;
    if (!excerpt.hasContext) return <Text testID={props.testID}>{excerpt.quote}</Text>;
    return <Text testID={props.testID}>{excerpt.prefix || null}<Text class="rounded-sm bg-foreground/12 px-0.5 text-foreground box-decoration-clone">{excerpt.quote}</Text>{excerpt.suffix || null}</Text>;
  };
}
