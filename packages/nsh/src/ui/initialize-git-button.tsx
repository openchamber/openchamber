import { cleanup, createMotion, Image, signal, Text } from "nsh";

import { canOfferGitInitialization } from "@/components/views/git/gitInitialization";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { notifyGitStatusInvalidated } from "@/lib/gitStatusInvalidation";
import { OpencodeApiError, opencodeClient } from "@/lib/opencode/client";
import { captureRuntimeInstance } from "@/lib/runtime-switch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { icons } from "./icons";
import { toast } from "./toast";

export type InitializeGitButtonProps = {
  directory: string;
  homeDirectory?: string | null;
  git?: Pick<NonNullable<ReturnType<typeof getRegisteredRuntimeAPIs>>["git"], "checkIsGitRepository">;
  recheckRepository?: (directory: string) => Promise<boolean>;
  initializeGit?: (directory: string) => Promise<void>;
  busy?: boolean;
  testID?: string;
};

async function recheckGit(directory: string, git: InitializeGitButtonProps["git"]): Promise<boolean> {
  if (!git) return false;
  notifyGitStatusInvalidated(directory);
  return git.checkIsGitRepository(directory);
}

function LoadingIcon() {
  const spin = createMotion({ enter: "spin", duration: 1000, ignoreReduceMotion: true });
  cleanup(() => spin.stop());
  return (
    <Image
      src={icons["loader-4"]}
      class="size-4 shrink-0 tint-current"
      style={{ transform: spin.transform }}
      accessibilityElementsHidden
    />
  );
}

export function InitializeGitButton(props: InitializeGitButtonProps) {
  const pending = signal(false);
  const initialized = signal<{ directory: string; currentRuntime: () => boolean } | null>(null);
  const busy = () => props.busy === true || pending();
  const eligible = () => {
    const repository = initialized();
    if (repository?.directory === props.directory && repository.currentRuntime()) return false;
    return canOfferGitInitialization(props.directory, props.homeDirectory);
  };
  const label = () => t("gitView.empty.initializeGit");

  const initialize = async () => {
    if (busy() || !eligible()) return;
    const directory = props.directory;
    const git = props.git ?? getRegisteredRuntimeAPIs()?.git;
    const recheckRepository = props.recheckRepository;
    const currentRuntime = captureRuntimeInstance();
    pending.set(true);

    try {
      if (props.initializeGit) await props.initializeGit(directory);
      else await opencodeClient.initializeGit(directory);
    } catch (error) {
      pending.set(false);
      if (!currentRuntime()) return;
      const failure = error instanceof OpencodeApiError ? error : null;
      if (failure?.status === 404 && failure.tag === undefined) {
        toast.error(t("gitView.toast.initializeGitNeedsNewerOpenCode"));
      } else {
        toast.error(t("gitView.toast.initializeGitFailed"), { description: failure?.detail || undefined });
      }
      return;
    }

    let isRepository = false;
    if (currentRuntime()) {
      try {
        isRepository = await (recheckRepository ? recheckRepository(directory) : recheckGit(directory, git));
      } catch {
        isRepository = false;
      }
    }
    if (currentRuntime() && isRepository) {
      initialized.set({ directory, currentRuntime });
      pending.set(false);
      return;
    }
    pending.set(false);
    if (currentRuntime()) toast.error(t("gitView.toast.initializeGitNotDetected"));
  };

  return () => eligible() ? (
    <Button
      testID={props.testID}
      variant="outline"
      size="sm"
      class={`mt-3 gap-1.5 antialiased focus-visible:bg-btn-outline-bg-hover ${busy() ? "px-2" : ""}`}
      accessibilityLabel={label()}
      disabled={busy()}
      onPress={() => void initialize()}
    >
      {() => busy() ? <LoadingIcon /> : null}
      <Text>{label()}</Text>
    </Button>
  ) : null;
}
