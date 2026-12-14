import { View } from "nsh";

import { ComposerAutocompletePopups } from "../../src/ui/composer-autocomplete-popups";
import { COMPOSER_POPUPS_FRAME_HEIGHT, composerAutocompletePopupsStates } from "../../src/ui/composer-autocomplete-popups.states";
import { probe } from "../probe";

const ignore = () => undefined;

export function ComposerAutocompletePopupsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {composerAutocompletePopupsStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="relative justify-end" style={{ width, height: COMPOSER_POPUPS_FRAME_HEIGHT, direction }}>
          <View class="relative h-10 w-full">
            <ComposerAutocompletePopups
              testID={id}
              {...props}
              commandRef={ignore}
              skillRef={ignore}
              snippetRef={ignore}
              mentionRef={ignore}
              emojiRef={ignore}
              onCommandSelect={(command) => probe(`${id}:command:${command.name}`)()}
              onSkillSelect={(name) => probe(`${id}:skill:${name}`)()}
              onSnippetSelect={(_snippet, trigger) => probe(`${id}:snippet:${trigger}`)()}
              onFileSelect={(file) => probe(`${id}:file:${file.path}`)()}
              onAgentSelect={(name) => probe(`${id}:agent:${name}`)()}
              currentSessionId={null}
              onEmojiSelect={(emoji) => probe(`${id}:emoji:${emoji}`)()}
              onClose={probe(`${id}:close`)}
              mentionProps={{ directory: "/workspace/openchamber" }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
