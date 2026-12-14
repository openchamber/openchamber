import { ComposerFooter } from "@/components/chat/composer/ui/ComposerFooter";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import { composerFooterClasses, composerFooterStates } from "../../../src/ui/composer-footer.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

useConfigStore.setState({ dictationEnabled: false });

const noop = () => undefined;

export function ComposerFooterFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {composerFooterStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                <ComposerFooter
                  {...(state.isMobile ? composerFooterClasses.mobile : composerFooterClasses.desktop)}
                  isMobile={state.isMobile}
                  isVSCode={false}
                  sessionId="ses-1"
                  newSessionDraftOpen={false}
                  messageLength={state.hasContent ? 42 : 0}
                  canSend={state.canSend}
                  canAbort={state.canAbort}
                  canQueueFollowUp={false}
                  hasContent={state.hasContent}
                  permissionMode="ask"
                  isPermissionAutoAcceptInteractive
                  permissionModesLock={null}
                  dictationActive={false}
                  onPickLocalFiles={noop}
                  onOpenGitHubPicker={noop}
                  onOpenAttachSheet={noop}
                  onCyclePermissionMode={noop}
                  onPrimaryAction={noop}
                  onAbort={noop}
                  onStartDictation={noop}
                  onDictationInsert={noop}
                  onDictationInsertAndSend={noop}
                  onDictationSendStart={noop}
                  onDictationStart={noop}
                  onDictationContentHeightChange={noop}
                  isBtw={state.isBtw}
                  btwSelection={{ agent: undefined, model: null, variant: undefined }}
                  waitingForOpenCode={state.waitingForOpenCode ?? false}
                  parallelRun={state.parallelRunCount ? { runCount: state.parallelRunCount, launching: false, onLaunch: noop } : null}
                />
              </Tag>
            </div>
          ))}
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
