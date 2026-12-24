import { computed, platform, signal, Text, View, windowSize } from "nsh";

import type { getOpenCodeTrustSnapshot, OpenCodeTrustChoice, OpenCodeTrustItem, settleOpenCodeTrust } from "@/lib/opencodeTrust";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";

export type OpenCodeTrustDialogProps = {
  request?: Pick<NonNullable<ReturnType<typeof getOpenCodeTrustSnapshot>>, "directory" | "items"> | null;
  settleOpenCodeTrust?: typeof settleOpenCodeTrust;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] text-muted-foreground";
const LIST = "rounded-lg bg-surface-muted px-3 py-2 text-[13px] leading-[21px] break-all text-surface-foreground";

const sections = ["plugins", "commands", "values", "permissions"] as const;
type Section = (typeof sections)[number];

const sectionByKind = {
  plugin: "plugins",
  package: "plugins",
  config: "plugins",
  mcp: "commands",
  lsp: "commands",
  formatter: "commands",
  shell: "commands",
  env: "values",
  file: "values",
  permission: "permissions",
} satisfies Record<OpenCodeTrustItem["kind"], Section>;

function label(item: OpenCodeTrustItem): string {
  switch (item.kind) {
    case "plugin": return item.name || item.source;
    case "package": return t("projects.opencodeTrust.kind.package", { name: item.name });
    case "config": return t("projects.opencodeTrust.kind.config", { path: item.source });
    case "mcp": return t("projects.opencodeTrust.kind.mcp", { name: item.name });
    case "lsp": return t("projects.opencodeTrust.kind.lsp", { name: item.name });
    case "formatter": return t("projects.opencodeTrust.kind.formatter", { name: item.name });
    case "shell": return t("projects.opencodeTrust.kind.shell");
    case "env": return t("projects.opencodeTrust.kind.env", { name: item.name });
    case "file": return t("projects.opencodeTrust.kind.file", { path: item.name });
    case "permission": return item.name
      ? t("projects.opencodeTrust.permission.agent", { name: item.name })
      : t("projects.opencodeTrust.permission.everyAgent");
  }
}

export function OpenCodeTrustDialog(props: OpenCodeTrustDialogProps) {
  const saving = signal(false);
  const settle = async (choice: OpenCodeTrustChoice) => {
    if (saving() || !props.request || !props.settleOpenCodeTrust) return;
    saving.set(true);
    try {
      if (await props.settleOpenCodeTrust(choice) === "failed") {
        toast.error(t("projects.opencodeTrust.saveFailed"));
      }
    } finally {
      saving.set(false);
    }
  };
  const items = (section: Section) => computed(() => props.request?.items.filter((item) => sectionByKind[item.kind] === section) ?? []);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const description = () => t("projects.opencodeTrust.description", { path: props.request?.directory ?? "" });

  return (
    <Dialog open={Boolean(props.request)} onOpenChange={(open) => { if (!open) void settle("skip"); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        layerClass="z-[70]"
        backdropClass="z-[70]"
        layerStyle={{ direction: direction() }}
        sheet={platform.idiom === "phone"}
        showCloseButton={false}
        closeOnEscape={!saving()}
        closeOnBackdropPress={!saving()}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("projects.opencodeTrust.title")}</DialogTitle>
          <DialogDescription testID={id("description")} class="break-words">{description()}</DialogDescription>
        </DialogHeader>
        <ScrollableOverlay
          frameTestID={id("scroll")}
          class={`max-h-[${windowSize().height * 0.4}px]`}
          contentClass="gap-3"
          fillContainer={false}
          disableHorizontal
        >
          {sections.map((section) => {
            const rows = items(section);
            return () => rows().length > 0 ? (
              <View class="gap-1">
                <Text testID={id(`${section}-label`)} class={META}>{t(`projects.opencodeTrust.${section}`)}</Text>
                <View testID={id(section)} class={`${LIST}${section === "plugins" ? " font-mono" : ""}`}>
                  {rows().map((item, index) => section === "commands" || section === "permissions" ? (
                    <Text testID={id(`${section}-${index + 1}`)} class="leading-[22.125px]">
                      <Text>{label(item)}</Text><Text class="text-muted-foreground">{" — "}</Text><Text class="font-mono">{item.detail}</Text>
                    </Text>
                  ) : <Text testID={id(`${section}-${index + 1}`)}>{label(item)}</Text>)}
                </View>
              </View>
            ) : null;
          })}
          <Text testID={id("paused")} class={META}>{t("projects.opencodeTrust.paused")}</Text>
        </ScrollableOverlay>
        <DialogFooter testID={id("footer")}>
          <Button testID={id("skip")} variant="ghost" autoFocus disabled={saving()} onPress={() => void settle("skip")} label={t("projects.opencodeTrust.skip")} />
          <Button testID={id("trust")} disabled={saving()} onPress={() => void settle("trust")} label={t("projects.opencodeTrust.trust")} />
        </DialogFooter>
        <View testID={id("close")} role="button" accessibilityLabel={t("dialog.common.actions.close")}
          class="absolute top-2.5 end-2.5 z-10 size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          onPress={() => void settle("skip")}>
          <Icon name="close" class="size-4" />
        </View>
      </DialogContent>
    </Dialog>
  );
}
