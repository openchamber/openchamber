import { effect, signal, Text, View } from "nsh";
import { openUrl } from "../../host/open-url";
import { AboutLogo } from "../about-logo/about-logo";
import { Dialog, DialogContent } from "../dialog/dialog";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { Spinner } from "../spinner";

type Diagnostics = {
  prepare: () => Promise<string>;
  copy: (report: string) => Promise<boolean>;
  notify: (copied: boolean) => void;
};

type AboutDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverVersion: () => Promise<string | null>;
  desktopVersion: () => Promise<string | null>;
  openCodeVersion: () => Promise<string | null>;
  diagnostics?: Diagnostics;
  onLink?: (url: string) => void;
  strings: {
    chamberVersion: (version: string) => string;
    codeVersion: (version: string) => string;
    unknown: string;
    copy: string;
    copied: string;
    preparing: string;
    description: string;
    footer: string;
    logo: string;
  };
};

const META = "text-[12.5px] leading-[18px] text-muted-foreground";

function VersionRow(props: { format: (value: string) => string; value: string | undefined; testID: string }) {
  const parts = () => props.format("\0").split("\0");
  return <>{props.value === undefined ? (
    <View testID={props.testID} class={`flex-row items-center justify-center ${META}`}>
      <Text>{parts()[0]}</Text><Spinner class="size-3.5" /><Text>{parts()[1]}</Text>
    </View>
  ) : <Text testID={props.testID} class={`text-center ${META}`}>{props.format(props.value)}</Text>}</>;
}

function SocialLink(props: { label: string; url: string; icon: IconName; onLink?: (url: string) => void; labelTestID: string }) {
  return (
    <View role="link" accessibilityLabel={props.label} class={`flex-row items-center gap-1.5 transition-colors hover:text-foreground ${META}`}
      onPress={() => props.onLink ? props.onLink(props.url) : void openUrl(props.url)}>
      <Icon name={props.icon} /><Text testID={props.labelTestID}>{props.label}</Text>
    </View>
  );
}

export function AboutDialog(props: AboutDialogProps) {
  const chamber = signal<string | null | undefined>(undefined);
  const code = signal<string | null | undefined>(undefined);
  const report = signal<string | null>(null);
  const preparing = signal(false);
  const copied = signal(false);
  const copying = signal(false);
  effect(() => {
    if (!props.open) return;
    let active = true;
    const loadVersions = async () => {
      const server = await props.serverVersion().catch(() => null);
      const value = server?.trim() ? server : await props.desktopVersion().catch(() => null);
      if (active) chamber.set(value);
    };
    void loadVersions();
    void props.openCodeVersion().catch(() => null).then(value => {
      if (active) code.set(value?.trim() || null);
    });
    const diagnostics = props.diagnostics;
    if (diagnostics) {
      report.set(null);
      preparing.set(true);
      void diagnostics.prepare().catch(() => null).then(value => {
        if (!active) return;
        report.set(value);
        preparing.set(false);
      });
    }
    return () => { active = false; };
  });

  const copy = async () => {
    const diagnostics = props.diagnostics;
    const value = report();
    if (!diagnostics || !value || copying()) return;
    copying.set(true);
    copied.set(false);
    try {
      const ok = await diagnostics.copy(value).catch(() => false);
      copied.set(ok);
      diagnostics.notify(ok);
    } finally {
      copying.set(false);
    }
  };
  const version = (value: string | null | undefined) => value === null ? props.strings.unknown : value;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent accessibilityLabel="OpenChamber" testID="about-popup" class="max-w-xs p-6">
        <View class="items-center gap-4">
          <AboutLogo label={props.strings.logo} />
          <View class="items-center gap-1">
            <Text testID="about-title" role="header" class="text-[18px] leading-7 font-semibold">OpenChamber</Text>
            <View class="gap-0.5">
              <VersionRow testID="about-paragraph-0" format={props.strings.chamberVersion} value={version(chamber())} />
              <VersionRow testID="about-paragraph-1" format={props.strings.codeVersion} value={version(code())} />
            </View>
          </View>
          {props.diagnostics ? (
            <View class="items-center gap-2 pt-2">
              <View role="button" testID="copy-diagnostics" disabled={copying() || preparing() || !report()} onPress={copy}
                class={`${META} hover:text-foreground hover:underline disabled:opacity-50`}>
                <Text>{copied() ? props.strings.copied : preparing() ? props.strings.preparing : props.strings.copy}</Text>
              </View>
              <Text testID="about-paragraph-2" class="text-center text-[12px] leading-[17px] text-muted-foreground">{props.strings.description}</Text>
            </View>
          ) : null}
          <View class="items-center gap-2 pt-2">
            <View class="flex-row items-center gap-4">
              <SocialLink labelTestID="about-link-0" label="GitHub" url="https://github.com/openchamber/openchamber" icon="github-fill" onLink={props.onLink} />
              <SocialLink labelTestID="about-link-1" label="Discord" url="https://discord.gg/ZYRSdnwwKA" icon="discord-fill" onLink={props.onLink} />
            </View>
            <SocialLink labelTestID="about-link-2" label="@openchamber_dev" url="https://x.com/openchamber_dev" icon="twitter-xfill" onLink={props.onLink} />
          </View>
          <Text testID={`about-paragraph-${props.diagnostics ? 3 : 2}`} class={`pt-2 ${META}`}>{props.strings.footer}</Text>
        </View>
      </DialogContent>
    </Dialog>
  );
}
