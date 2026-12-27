import "../../src/host/install";

import { computed, mount, signal, Text, View } from "nsh";
import { Data } from "openchamber-native";

import { status } from "../../src/sources/desktop-data";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { SimpleMarkdownRenderer } from "../../src/ui/markdown-renderer";

const SERVER = "http://pictures.test";
Data.connect(SERVER, null, "token");
switchRuntimeEndpoint({ apiBaseUrl: SERVER, runtimeKey: "local" });

const connected = computed(() => status().server === SERVER);
const opened = signal<string[]>([]);
const documentAssets = { filePath: "/project/docs/README.md", workspaceRoot: "/project", onOpenFile: (path: string) => opened.set([...opened(), path]), colorScheme: "light" as const };
const content = [
  "[Foreign file](%5C%5Cevil.example%5Cshare%5Ca.txt)",
  "[Own file](guide.md)",
  "![natural](near.png)",
  "[![linked](../badge.png)](https://example.com)",
  '<img alt="narrow" src="near.png" width="60">',
  '<img alt="square" src="near.png" width="80" height="80">',
  '<img alt="wide" src="near.png" width="2000">',
  "![foreign](%5C%5Cevil.example%5Cshare%5Ca.png)",
  "![foreign slash](/%2Fevil.example/share/b.png)",
].join("\n\n");

mount(() => (
  <View style={{ width: 400 }}>
    <Text>{() => `Opened: ${opened().join(" ")}`}</Text>
    {() => (connected() ? <SimpleMarkdownRenderer content={content} documentAssets={documentAssets} allowRawHtml enableFileReferences={false} /> : null)}
  </View>
));
