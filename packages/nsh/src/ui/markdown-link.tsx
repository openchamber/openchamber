import { context, effect, Image, signal, Text, View } from "nsh";
import type { JSX, Modifiers, PressEvent } from "nsh";

import type { classifyMarkdownHref } from "@/components/chat/markdown/markdownLinkActions";
import { INLINE_REFERENCE_CHIP_CLASS, INTERACTIVE_REFERENCE_CHIP_CLASS, REFERENCE_CHIP_LABEL_CLASS, buildAgentMentionUrl } from "@/lib/messages/inlineMessageLinks";
import type { ReferenceLinkChip } from "@/lib/messages/referenceLinkChip";
import type { SessionMentionChip } from "@/lib/messages/sessionMentionChip";
import type { SessionLinkTarget } from "@/lib/sessionLinks";

import { openUrl } from "../host/open-url";
import { openPressedLink } from "../state/app-link-confirmation";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { opensExternally } from "./markdown-file-references";
import type { createMarkdownFileReferences } from "./markdown-file-references";
import { Icon } from "./icon";
import { ReferenceLinkChipButton } from "./reference-link-chip-button";
import { rowTooltip } from "./row-tooltip";
import { SessionMentionChipButton } from "./session-mention-chip-button";

export type MarkdownHrefKind = ReturnType<typeof classifyMarkdownHref>;

export type MarkdownGuestAction = { label: string; activate: () => void };

const SHORT_INLINE_CODE_CHARS = 32;

export type MarkdownFileReferences = ReturnType<typeof createMarkdownFileReferences>;

/** The file part of React's MarkdownPresentationContext (`confirmFile`, `useOpenMarkdownFile`): the document's file references, null where they are off. */
export const MarkdownFileReferencesContext = context<MarkdownFileReferences | null>(null);

type FileReferenceSource = "href" | "path";

// React's useConfirmedInlineFile: the confirmed path of this exact probe, never one confirmed for an earlier probe.
function confirmedFileOf(files: MarkdownFileReferences | null, enabled: () => boolean, raw: () => string, kind: () => FileReferenceSource) {
  const confirmed = signal<{ raw: string; kind: FileReferenceSource; path: string } | null>(null);
  effect(() => {
    const value = raw();
    const source = kind();
    if (!files || !enabled() || !value) return;
    let live = true;
    void files.confirm(value, source).then((path) => {
      if (live) confirmed.set(path ? { raw: value, kind: source, path } : null);
    });
    return () => { live = false; };
  });
  return (): string | null => {
    const current = confirmed();
    return files && current && current.raw === raw() && current.kind === kind() ? current.path : null;
  };
}

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const textOf = (children: JSX.Element | undefined): string => (children === String(children) ? String(children) : "");

const INLINE_CODE_CHIP = "rounded-[6px] bg-markdown-inline-code-chip px-[0.35rem] py-[0.1rem] font-mono text-[12px] text-markdown-inline-code";

export type MarkdownInlineCodeProps = {
  children?: JSX.Element;
  className?: string;
  confirmedFile?: (raw: string) => string | null;
  /** `external`: the press held the open-externally modifier (Command on Apple platforms, Control elsewhere). */
  openFile?: (raw: string, path: string, external: boolean) => void;
  tapChecksFile?: (raw: string) => boolean;
  openTappedFile?: (raw: string) => void;
  testID?: string;
};

export function MarkdownInlineCode(props: MarkdownInlineCodeProps) {
  const files = MarkdownFileReferencesContext();
  const raw = () => textOf(props.children);
  const confirmed = confirmedFileOf(files, () => !props.confirmedFile, raw, () => "path");
  const path = () => (props.confirmedFile ? props.confirmedFile(raw()) : confirmed());
  const short = () => raw().length > 0 && raw().length <= SHORT_INLINE_CODE_CHARS;
  // React's activateMarkdownFile: a confirmed file opens in the system with the open-externally modifier.
  const press = (event: PressEvent) => {
    const file = path();
    if (file) {
      const external = opensExternally(event.modifiers);
      if (props.openFile) props.openFile(raw(), file, external);
      else files?.open(raw(), file, external);
    } else if (props.tapChecksFile?.(raw())) props.openTappedFile?.(raw());
  };
  return (
    <View
      testID={props.testID}
      role={path() ? "button" : undefined}
      focusable={path() !== null}
      onPress={path() || props.tapChecksFile?.(raw()) ? press : undefined}
      style={{ direction: "ltr" }}
      class={cx(
        path()
          ? "font-mono text-[12px] leading-[15px] text-markdown-link underline hover:text-markdown-link-hover"
          : short() ? `${INLINE_CODE_CHIP} leading-[15px]` : "min-w-0",
        cx("max-w-full", short() && "self-start"),
        props.className,
      )}
    >
      <Text>{path() || short() ? props.children : <Text class={INLINE_CODE_CHIP}>{props.children}</Text>}</Text>
    </View>
  );
}

export type MarkdownLinkProps = {
  href?: string;
  children?: JSX.Element;
  className?: string;
  title?: string;
  text?: string;
  purpose?: "copy" | "image";
  guestIdentifier?: string | null;
  guestAction?: (identifier: string) => MarkdownGuestAction | null;
  classify?: (href: string) => MarkdownHrefKind;
  confirmedFile?: (probe: string, kind: "href" | "path") => string | null;
  /** React's activateMarkdownHref; `modifiers` are the press's, for the open-externally and link-safety checks. */
  activate?: (href: string, text: string, path: string | null, modifiers: Modifiers) => void;
  activateAux?: (href: string, kind: MarkdownHrefKind) => void;
  mentionChip?: (session: SessionLinkTarget) => SessionMentionChip | undefined;
  referenceLink?: (href: string) => { chip: ReferenceLinkChip; url: string } | undefined;
  faviconUrl?: (href: string) => string | null;
  showPreview?: (href: string) => boolean;
  openPreview?: (href: string) => void;
  installExtension?: (install: NonNullable<MarkdownHrefKind["extensionInstall"]>) => void;
  isReference?: boolean;
  testID?: string;
};

export function LinkFavicon(props: { src: string; testID?: string }) {
  const failed = signal(false);
  return () =>
    failed() ? null : (
      <View testID={props.testID} class="me-1 size-[18px] items-center justify-center rounded border border-border bg-interactive-hover">
        <Image src={props.src} accessibilityElementsHidden class="size-3.5 rounded-sm" onError={() => failed.set(true)} />
      </View>
    );
}

function GuestIdentifierLink(props: MarkdownLinkProps & { identifier: string }) {
  return () => {
    const action = props.guestAction?.(props.identifier) ?? null;
    if (!action) return <Text>{props.children}</Text>;
    return (
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={action.label}
        tooltip={rowTooltip(action.label)}
        onPress={action.activate}
        class={props.className}
      >
        <Text>{props.children}</Text>
      </View>
    );
  };
}

function ScreenMarkdownHref(props: MarkdownLinkProps & { href: string }) {
  const files = MarkdownFileReferencesContext();
  const kind = () => props.classify?.(props.href) ?? null;
  const text = () => props.text ?? textOf(props.children);
  const probeKind = (): FileReferenceSource => (kind()?.probeHref ? "href" : "path");
  const probe = () => (kind()?.probeHref ? props.href : text());
  const confirmed = confirmedFileOf(files, () => !props.confirmedFile, probe, probeKind);
  const path = () => (props.confirmedFile ? props.confirmedFile(probe(), probeKind()) : confirmed());
  const open = (event: PressEvent) => {
    if (props.activate) return props.activate(props.href, text(), path(), event.modifiers);
    // React's activateMarkdownHref: a confirmed workspace file opens in the app, or in the system with the
    // open-externally modifier; anything else as a link.
    const file = path();
    if (file && files?.open(probe(), file, opensExternally(event.modifiers), probeKind())) return;
    openPressedLink(props.href);
  };

  return () => {
    const current = kind();
    const attachment = current?.attachment;
    if (attachment) {
      return (
        <View
          testID={props.testID}
          role={attachment.openable ? "button" : undefined}
          tooltip={rowTooltip(attachment.filename)}
          class={cx("flex-row", attachment.openable ? INTERACTIVE_REFERENCE_CHIP_CLASS : INLINE_REFERENCE_CHIP_CLASS)}
        >
          <Icon name="file-text" class="size-[13.475px] shrink-0" />
          <Text class={REFERENCE_CHIP_LABEL_CLASS}>{attachment.filename}</Text>
        </View>
      );
    }
    const install = current?.extensionInstall;
    if (install) {
      return (
        <View class="flex-row">
          <Button testID={props.testID} variant="outline" size="sm" class="my-1" onPress={() => props.installExtension?.(install)}>
            <Icon name="download" class="size-4" />
            <Text>{props.children}</Text>
          </Button>
        </View>
      );
    }
    const session = current?.session;
    const chip = session ? props.mentionChip?.(session) : undefined;
    if (session && chip) return <SessionMentionChipButton chip={chip} target={session} />;
    const reference = props.referenceLink?.(props.href);
    if (reference) return <ReferenceLinkChipButton chip={reference.chip} url={reference.url} />;
    const agent = current?.agent;
    if (agent) {
      return (
        <View testID={props.testID} role="link" onPress={() => void openUrl(buildAgentMentionUrl(agent))} class="text-primary hover:underline">
          <Text>{props.children}</Text>
        </View>
      );
    }
    const skill = current?.skill ?? null;
    const favicon = current?.external && !path() && !props.isReference ? props.faviconUrl?.(props.href) ?? null : null;
    const preview = props.showPreview?.(props.href) ?? false;
    return (
      <View class="flex-row items-center">
        {favicon ? <LinkFavicon testID={part(props.testID, "favicon")} src={favicon} /> : null}
        <View
          testID={props.testID}
          role="link"
          accessibilityLabel={skill ? `$${skill}` : undefined}
          tooltip={rowTooltip(skill ? `$${skill}` : props.title)}
          onPress={open}
          onMouseUp={(event) => {
            if (event.button === "middle" && current) props.activateAux?.(props.href, current);
          }}
          style={text() === props.href ? { direction: "ltr" } : undefined}
          class={cx(
            skill ? cx("flex-row", INTERACTIVE_REFERENCE_CHIP_CLASS) : props.className,
            !skill && "text-markdown-link hover:text-markdown-link-hover",
            path() && "underline",
          )}
        >
          {skill ? <Icon name="book-open" class="size-[13.475px] shrink-0" /> : null}
          {skill ? <Text class={REFERENCE_CHIP_LABEL_CLASS}>{skill}</Text> : <Text>{props.children}</Text>}
        </View>
        {preview ? (
          <View class="ms-1" tooltip={rowTooltip(t("terminalView.preview.openTitle"))}>
            <Button
              testID={part(props.testID, "preview")}
              variant="ghost"
              size="xs"
              accessibilityLabel={t("terminalView.preview.open")}
              onPress={() => props.openPreview?.(props.href)}
            >
              <Icon name="global" class="size-3.5" />
            </Button>
          </View>
        ) : null}
      </View>
    );
  };
}

export function MarkdownLink(props: MarkdownLinkProps) {
  return () => {
    if (props.purpose) {
      return <Text testID={props.testID} class={props.className}>{props.children}</Text>;
    }
    if (props.guestIdentifier !== undefined && props.guestIdentifier !== null) {
      return <GuestIdentifierLink {...props} identifier={props.guestIdentifier} />;
    }
    const href = props.href;
    if (!href) return <Text testID={props.testID} class={props.className}>{props.children}</Text>;
    return <ScreenMarkdownHref {...props} href={href} />;
  };
}
