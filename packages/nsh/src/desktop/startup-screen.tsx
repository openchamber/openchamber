import { Text, View } from "nsh";

export function StartupScreen(props: { failure: string; onRestart: () => void }) {
  return (
    <View testID="desktop-startup" class="flex-1 items-center justify-center bg-background p-6">
      <Text testID="desktop-startup-status" class="text-[13px] leading-[1.5] font-normal text-muted-foreground antialiased">
        {props.failure || "Connecting to OpenChamber…"}
      </Text>
      {props.failure ? (
        <Text role="button" focusable class="mt-4 text-[13px] leading-[1.5] font-normal text-foreground antialiased" onPress={props.onRestart}>
          Restart OpenChamber
        </Text>
      ) : null}
    </View>
  );
}
