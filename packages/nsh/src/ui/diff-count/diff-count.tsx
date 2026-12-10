import { Text } from "nsh";

const MINUS = "−";

export type DiffCountProps = {
  added: number;
  removed: number;
  hideZero?: boolean;
  class?: string;
  testID?: string;
};

export function DiffCount(props: DiffCountProps) {
  const showAdded = () => !props.hideZero || props.added > 0;
  const showRemoved = () => !props.hideZero || props.removed > 0;
  return (
    <>
      {showAdded() || showRemoved() ? (
        <Text testID={props.testID} class={`shrink-0 whitespace-nowrap tabular-nums ${props.class ?? ""}`}>
          {showAdded() ? <Text class="text-status-success">{`+${props.added}`}</Text> : null}
          {showAdded() && showRemoved() ? " " : null}
          {showRemoved() ? <Text class="text-status-error">{`${MINUS}${props.removed}`}</Text> : null}
        </Text>
      ) : null}
    </>
  );
}
