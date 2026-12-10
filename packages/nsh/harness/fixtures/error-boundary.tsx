import { signal, Storage, Text, View } from "nsh";

import { ErrorBoundary } from "../../src/ui/error-boundary/error-boundary";
import { ERROR_FRAME_WIDTH, ERROR_MESSAGE, errorTestIds } from "../../src/ui/error-boundary/error-boundary.states";
import type { ErrorBoundaryUnit } from "../../src/ui/error-boundary/error-boundary.states";
import { probe } from "../probe";

export const ERROR_COPY_KEY = "__error_copy__";

const broken = signal(true);

function Thrower() {
  if (broken()) throw new Error(ERROR_MESSAGE);
  return <Text>Recovered</Text>;
}

function ErrorFrame(props: { unit: ErrorBoundaryUnit }) {
  const copied = probe("copy");
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: ERROR_FRAME_WIDTH }}>
      <ErrorBoundary
        defaultDetailsOpen={props.unit === "error-boundary-details"}
        testIDs={errorTestIds}
        onCopy={(payload) => {
          copied();
          void Storage.setItem(ERROR_COPY_KEY, payload);
          return true;
        }}
      >
        <Thrower />
      </ErrorBoundary>
      <View role="button" accessibilityLabel="Fix the error" onPress={() => broken.set(false)} class="absolute top-0 start-0 size-px" />
    </View>
  );
}

export function ErrorBoundaryFixture() {
  return <ErrorFrame unit="error-boundary" />;
}

export function ErrorBoundaryDetailsFixture() {
  return <ErrorFrame unit="error-boundary-details" />;
}
