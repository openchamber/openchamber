import { Text } from "nsh";
import { TooltipContent } from "./tooltip";

export type SessionsTabTitleProps = {
  title: string;
  testID?: string;
};

export function SessionsTabTitle(props: SessionsTabTitleProps) {
  return () => {
    const { title } = props;
    return (
      <Text
        testID={props.testID}
        class="text-sm font-medium truncate"
        tooltip={title ? <TooltipContent><Text>{title}</Text></TooltipContent> : undefined}
      >
        {title}
      </Text>
    );
  };
}
