import { mount, signal, View } from "nsh";

import { AssistantTurnFooterFactsRow } from "../../src/ui/assistant-turn-footer";
import { Button } from "../../src/ui/button";

function Footer() {
  const room = signal(500);
  const model = signal("Model 5.4");
  const agent = signal<string | undefined>(undefined);
  return (
    <View class="flex-1">
      <View class="flex-row gap-2">
        <Button testID="narrow" label="Narrow" onPress={() => room.set(100)} />
        <Button testID="wide" label="Wide" onPress={() => room.set(500)} />
        <Button testID="same-width" label="Same width" onPress={() => model.set("Model 4.5")} />
        <Button testID="add-agent" label="Agent" onPress={() => agent.set("reviewer")} />
      </View>
      <View style={{ width: room() }}>
        <AssistantTurnFooterFactsRow testID="row" modelName={model()} providerID={null} agentName={agent()} effortLabel="high" durationText="12s" timestamp={null}
          factsClass="text-[12.5px] leading-[18px]" />
      </View>
    </View>
  );
}

mount(Footer);
