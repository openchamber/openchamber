import { effect, host, signal, untracked, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { FOCUS_FILL } from "../../src/ui/focus";
import { Toaster } from "../../src/ui/sonner";
import { toasterOf } from "../../src/ui/toast";
import { useSessionMarkdownExport } from "../../src/ui/use-session-markdown-export";
import {
  exportDirectory, exportFilename, exportFrameHeight, exportHistory, exportSession, exportTrees,
  savedExportPath, sessionMarkdownExportState,
} from "../../src/ui/use-session-markdown-export.states";
import { probe } from "../probe";

export function SessionMarkdownExportFixture() {
  const state = sessionMarkdownExportState(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(state.locale === "en");
  if (!ready()) void showLocale(state.locale).then(ready.set);
  const toaster = toasterOf();
  let resolveLineage: (() => void) | undefined;
  let cached = false;
  const { requestExport, dialog } = useSessionMarkdownExport({
    testID: state.id,
    sheet: state.sheet ?? false,
    childSessionsWindowed: host.params.lineage === "fail" || host.params.lineage === "ready",
    ensureLineageLoaded: async (rootIds) => {
      probe(`lineage:${[...rootIds].join(",")}`)();
      if (host.params.lineage !== "ready") return false;
      await new Promise<void>((resolve) => { resolveLineage = resolve; });
      cached = true;
      return true;
    },
    activeSessionTreeFromCache: () => cached ? exportTrees.many : exportTrees.leaf,
    loadExportRecords: (target) => {
      probe(`load:${target.directory}:${target.sessionID}`)();
      return exportHistory(state, target.sessionID);
    },
    formatSessionAsMarkdown: (records, title, children) => {
      probe(`format:${JSON.stringify({ title, root: records[0]?.info.id, children })}`)();
      return `# ${title}`;
    },
    buildExportFilename: (title) => {
      probe(`filename:${title}`)();
      return exportFilename;
    },
    saveAsMarkdownDesktop: async (content, filename) => {
      probe(`save:${filename}:${content}`)();
      return state.desktop ? savedExportPath : null;
    },
    downloadAsMarkdown: (content, filename) => probe(`download:${filename}:${content}`)(),
    revealExportedMarkdown: async (path) => {
      probe(`reveal:${path}`)();
      return false;
    },
  });
  const request = () => requestExport(exportSession, state.missingDirectory ? null : exportDirectory, exportTrees[state.tree]);
  effect(() => {
    if (ready() && state.start === "request") untracked(request);
  });
  const press = () => {
    probe("trigger")();
    request();
  };
  const toastIDs = () => {
    const byKind = new Map<string, number>();
    return Object.fromEntries(toaster.shown().map((entry) => {
      const kind = toaster.contents()[entry.id]?.kind ?? "toast";
      const number = (byKind.get(kind) ?? 0) + 1;
      byKind.set(kind, number);
      return [entry.id, `${state.id}-${kind}${number === 1 ? "" : `-${number}`}`];
    }));
  };
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: exportFrameHeight, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      <View class="p-4 items-start">
        <Button testID={`${state.id}-trigger`} class={FOCUS_FILL} size="sm" variant="outline" label={t("sessions.sidebar.session.menu.exportMarkdown")} onPress={press} />
        {host.params.lineage === "ready" ? <Button testID="lineage-ready" label="Finish loading lineage" onPress={() => resolveLineage?.()} /> : null}
      </View>
      {dialog}
      <Toaster closeLabel={t("dialog.common.actions.close")} rtl={state.locale === "ar"} testIDs={toastIDs()} />
    </View>
  );
}
