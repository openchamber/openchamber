import { effect, signal, Text, untracked, View } from "nsh";

import type { ReleaseNotesRelease } from "@/components/update/releaseNotes";
import { formatCanaryBuild, parseCanaryVersion } from "@/lib/updateChannel";

import { openUrl } from "../host/open-url";
import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { ReleaseNotesBody } from "./release-notes-body";
import { SETTINGS_SECTION_TITLE_CLASS, SettingsSection } from "./settings-section";

const GITHUB_RELEASES_URL = "https://github.com/openchamber/openchamber/releases";

const TITLE_KEYS = {
  installed: {
    current: "settings.openchamber.about.releaseNotes.current",
    since: "settings.openchamber.about.releaseNotes.since",
  },
  app: {
    current: "settings.openchamber.about.releaseNotes.app.current",
    since: "settings.openchamber.about.releaseNotes.app.since",
  },
  server: {
    current: "settings.openchamber.about.releaseNotes.server.current",
    since: "settings.openchamber.about.releaseNotes.server.since",
  },
} as const;

const releaseDate = (isoDate: string): string => {
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new DateTimeFormat(currentIntlLocale(), { year: "numeric", month: "short", day: "numeric" }).format(date);
};

type ReleaseLabel = { version: string; date: string | null } | null;

function ReleaseCard(props: { release: ReleaseNotesRelease; label: ReleaseLabel; testID?: string }) {
  return () => {
    const label = props.label;
    return (
      <View testID={props.testID} class="rounded-lg bg-oc-tile p-4">
        {label ? (
          <View class="mb-3 flex-row items-center gap-3">
            <Text class="rounded bg-primary-base/10 px-1.5 py-0.5 font-mono text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-primary-base">{label.version}</Text>
            {label.date ? <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{label.date}</Text> : null}
          </View>
        ) : null}
        <ReleaseNotesBody notes={props.release} folded={label !== null} />
      </View>
    );
  };
}

export type AboutReleaseNotesProps = {
  version: string;
  since: string | null;
  describeVersion: (version: string, beside?: string | null) => string;
  owner: keyof typeof TITLE_KEYS;
  fetchReleaseNotes?: (version: string, since: string | null, signal?: AbortSignal) => Promise<ReleaseNotesRelease[] | null>;
  formatReleaseDate?: (isoDate: string) => string;
  testID?: string;
};

export function AboutReleaseNotes(props: AboutReleaseNotesProps) {
  const loaded = signal<{ key: string; releases: ReleaseNotesRelease[] } | null>(null);
  const requestKey = () => `${props.since ?? ""}>${props.version}`;
  const formatDate = (isoDate: string) => (props.formatReleaseDate ?? releaseDate)(isoDate);

  effect(() => {
    const version = props.version;
    const since = props.since;
    const key = requestKey();
    const fetchNotes = props.fetchReleaseNotes;
    if (!fetchNotes) return;
    const controller = new AbortController();
    untracked(() => {
      void fetchNotes(version, since, controller.signal).then((releases) => {
        if (!controller.signal.aborted) loaded.set(releases ? { key, releases } : null);
      });
    });
    return () => controller.abort();
  });

  return () => {
    const current = loaded();
    const releases = current?.key === requestKey() ? current.releases : [];
    if (releases.length === 0) return null;
    const { since, version, owner } = props;
    const single = releases.length === 1 ? releases[0] : null;
    const showDate = single && !since && !parseCanaryVersion(single.version);
    const canaries = releases.map((release) => parseCanaryVersion(release.version));
    const labelOf = (release: ReleaseNotesRelease, index: number): ReleaseLabel => {
      const canary = canaries[index];
      if (!canary) return { version: `v${release.version}`, date: formatDate(release.date) };
      const sameDay = canaries.find((other, otherIndex) => otherIndex !== index && other?.builtOn.getTime() === canary.builtOn.getTime());
      return { version: t("updateDialog.canary.night", { date: formatCanaryBuild(canary, currentIntlLocale(), sameDay) }), date: null };
    };
    return (
      <SettingsSection
        testID={props.testID}
        title={(
          <Text role="header" accessibilityLevel={2} class={cx(SETTINGS_SECTION_TITLE_CLASS, "max-w-full")}>
            {since
              ? t(TITLE_KEYS[owner].since, { version: props.describeVersion(since, version) })
              : t(TITLE_KEYS[owner].current, { version: props.describeVersion(version) })}
            {showDate && single ? <Text class="whitespace-nowrap text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{` · ${formatDate(single.date)}`.replaceAll(" ", "\u00a0")}</Text> : null}
          </Text>
        )}
        headerAction={(
          <View
            testID={props.testID ? `${props.testID}-all` : undefined}
            role="link"
            accessibilityLabel={t("settings.openchamber.about.releaseNotes.allReleases")}
            class="flex-row items-center gap-1.5 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground transition-colors hover:text-foreground"
            onPress={() => { void openUrl(GITHUB_RELEASES_URL); }}
          >
            <Text>{t("settings.openchamber.about.releaseNotes.allReleases")}</Text>
            <Icon name="external-link" class="size-3.5" />
          </View>
        )}
        contentClass="space-y-2"
      >
        {releases.map((release, index) => (
          <ReleaseCard
            testID={props.testID ? `${props.testID}-release-${index}` : undefined}
            release={release}
            label={since ? labelOf(release, index) : null}
          />
        ))}
      </SettingsSection>
    );
  };
}
