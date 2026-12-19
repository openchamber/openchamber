import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import { Workspace } from "openchamber-native";

import { Button } from "../../src/ui/button";

const known = signal<number | null>(null);

const readParents = async () => {
  await Workspace.loadSessions("/work/app").catch(() => undefined);
  known.set((await Workspace.parentsOf(["ses_running"])).length);
};

mount(() => (
  <View>
    <Button testID="read" label="Read parents" onPress={() => { void readParents(); }} />
    <Text>{() => `parents ${known() ?? "unread"}`}</Text>
  </View>
));
