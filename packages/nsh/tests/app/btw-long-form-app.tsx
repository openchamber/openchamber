import "../../src/host/install";

import { host, mount, View } from "nsh";

import type { FormRequest } from "@/lib/opencode/model";

import { probe } from "../../harness/probe";
import { BtwMessages } from "../../src/app/btw/LiveBtwBody";
import { initializeLocale } from "../../src/lib/i18n";
import { fixtureSource } from "../../src/sources/transcript-source";
import { createTranscriptStore } from "../../src/stores/transcript";

void initializeLocale();

// A form taller than the panel's body: fourteen questions above its Submit and Cancel.
const form: FormRequest = {
  id: "frm_long",
  sessionID: "ses_fork",
  title: "Many questions",
  fields: Array.from({ length: 14 }, (_, index) => ({ key: `q${index}`, type: "string" as const, title: `Question ${index + 1}` })),
};

const store = createTranscriptStore(fixtureSource({ dir: String(host.params.fixtures) }));
store.load();

mount(() => (
  <View class="flex-1 justify-end bg-background p-6">
    <BtwMessages
      testID="btw"
      store={store}
      requests={{
        permissions: () => [],
        forms: () => [{ key: form.id, props: { form, keepDraft: true, replyToForm: async () => probe("reply")() } }],
      }}
      sessionId="ses_fork"
      directory="/work/app"
      working={false}
      refetch={async () => undefined}
    />
  </View>
));
