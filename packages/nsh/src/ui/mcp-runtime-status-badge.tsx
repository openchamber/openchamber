import { platform, Text, View } from "nsh";

type McpRuntimeStatusBadgeProps = {
  status: string | undefined;
  enabled: boolean;
  getStatusLabel: (status: string) => string;
  variant?: "compact" | "pill";
  testID?: string;
};

const statusTones = new Map([
  ["connected", "success"],
  ["failed", "error"],
  ["needs_auth", "warning"],
  ["blocked", "warning"],
]);

export function McpRuntimeStatusBadge(props: McpRuntimeStatusBadgeProps) {
  return () => {
    const status = props.status;
    if (!props.enabled || !status) return null;

    const tone = statusTones.get(status);
    const textColor = tone ? `text-status-${tone}` : "text-muted-foreground";
    const pill = props.variant === "pill";
    const pillFrame = pill ? "rounded-full px-2 py-0.5" : "";
    const fill = pill && tone ? `bg-status-${tone}-10` : "";

    return (
      <View testID={props.testID} class={`${pillFrame} ${fill}`}>
        <Text class={`text-[12px] leading-[17px] font-medium ${textColor}`}>
          <Text style={platform.os === "linux" ? { fontFamily: "system-ui, Liberation Sans" } : undefined}>●</Text>
          {` ${props.getStatusLabel(status)}`}
        </Text>
      </View>
    );
  };
}
