import "../../src/host/install";

import { host, mount, Text, View } from "nsh";
import { Data, Transcript } from "openchamber-native";

import { claimSideSession, createSideTranscript } from "../../src/app/btw/side-session";
import { fixtureSource } from "../../src/sources/transcript-source";
import { Button } from "../../src/ui/button";

const recorded = fixtureSource({ dir: String(host.params.fixtures) });
const shell = recorded.open();
Object.assign(Transcript, { openSide: () => shell, sideMessages: recorded.messages, subscribeSide: recorded.subscribe });

const revision = await Data.sideForms();

function Side() {
  claimSideSession(shell.id);
  const store = createSideTranscript(shell.id, null, true);
  return <Text>{`rows ${store.rows().length} busy ${store.busy()}`}</Text>;
}

mount(() => (
  <View class="flex-1 bg-background">
    <Side />
    <Button testID="follow" label="Follow again" onPress={() => Data.followSide(shell.id)} />
    <Button testID="reply" label="Reply" onPress={() => { void recorded.send(shell.id, { text: "Go on", attachments: [] }); }} />
    <Text>{`revision ${revision()}`}</Text>
  </View>
));
