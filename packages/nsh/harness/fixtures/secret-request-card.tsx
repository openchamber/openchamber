import { host, View } from "nsh";

import { SecretForgetCard, SecretRequestCard, SecretRunCard } from "../../src/ui/secret-request-card";
import { fixtureDirectory, fixtureFields, fixturePart, fixtureRequest, fixtureRun, secretCardStates, syntheticInput } from "../../src/ui/secret-request-card.states";
import { probe } from "../probe";

export function SecretRequestCardFixture() {
  const { id, width, direction, options } = secretCardStates.find((state) => state.id === host.params.state) ?? secretCardStates[0];
  let fields = fixtureFields(options);
  const props: Omit<Parameters<typeof SecretRunCard>[0], "run"> = {
    part: fixturePart,
    testID: id,
    directory: fixtureDirectory(options),
    offline: options.offline,
    remote: options.remote,
    callWaiting: !options.settled,
    onPageWaiting: (_node, partId) => { probe(`${id}:waiting:${partId}`)(); },
    readSecretRunFields: async () => fields,
    forgetSavedSecret: async ({ env }) => {
      if (!fields) throw new Error("No fixture field was loaded");
      probe(`${id}:forget:${env}`)();
      fields = { ...fields, saved: fields.saved.filter((saved) => saved !== env), savedGlobally: fields.savedGlobally.filter((saved) => saved !== env) };
      return fields;
    },
    answerSecretRequest: async (answer, directory) => {
      const addressed = answer.sessionId === fixturePart.sessionID && answer.callId === fixturePart.callID && directory === fixtureDirectory(options);
      if (!addressed) throw new Error("Unexpected request target");
      if ("declined" in answer) probe(`${id}:decline`)();
      else if ("value" in answer) probe(`${id}:request:${answer.value === syntheticInput}`)();
      else {
        const valuesMatch = Object.values(answer.values).every((value) => value === syntheticInput);
        probe(`${id}:run:${valuesMatch}:${Object.keys(answer.values).join(",")}:${answer.remember.join(",")}:${answer.save.join(",")}:${answer.saveGlobally.join(",")}:${answer.saved.join(",")}`)();
      }
      if (options.answer === "pending") return new Promise(() => undefined);
      if (options.answer === "fail") throw new Error("Fixture submit failed");
    },
  };
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={`${id}-frame`} style={{ width, direction }}>
        {options.kind === "run" ? <SecretRunCard {...props} run={fixtureRun} /> : options.kind === "forget" ? <SecretForgetCard {...props} />
          : <SecretRequestCard {...props} request={fixtureRequest} />}
      </View>
    </View>
  );
}
