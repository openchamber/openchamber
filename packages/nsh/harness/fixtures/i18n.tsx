import { host, Text, View } from "nsh";

import {
  applyPlural,
  currentIntlLocale,
  direction,
  initializeLocale,
  label,
  locale,
  LOCALES,
  normalizeLocale,
  setLocale,
  showLocale,
  t,
  template,
  type Locale,
} from "../../src/lib/i18n";
import { ListFormat, RelativeTimeFormat } from "../../src/lib/i18n/intl";
import { formatMoney } from "../../src/lib/money";
import { formatCompactNumber } from "../../src/lib/numberFormat";
import { formatDateTimeForPreference, formatTimeForPreference } from "../../src/lib/timeFormat";
import { Button } from "../../src/ui/button";

const SWITCHER: Locale[] = ["en", "uk", "ar"];

const MOMENT = new Date(2026, 2, 14, 15, 4).getTime();

function Row(props: { id: string; name: string; value: () => string }) {
  return (
    <View testID={props.id} class="flex-row items-center justify-between gap-6">
      <Text class="text-start text-[13px] leading-[18px] text-foreground/60">{props.name}</Text>
      <Text testID={`${props.id}-value`} class="text-end text-[13px] leading-[18px] text-foreground">{props.value()}</Text>
    </View>
  );
}

export function I18nFixture() {
  const requested = host.params.locale;
  if (typeof requested === "string" && (LOCALES as readonly string[]).includes(requested)) void showLocale(normalizeLocale(requested));
  else void initializeLocale();
  const status = () => t("chat.statusRow.modelStatus", { model: "Opus", status: applyPlural(template("chat.agentStatus.read.count"), 3) });
  const limit = () => t("chat.agentStatus.limit.later", {
    date: formatDateTimeForPreference(MOMENT, "auto", { month: "short", day: "numeric" }),
    time: formatTimeForPreference(MOMENT, "auto"),
  });
  return (
    <View testID="fixture" style={{ direction: direction() }} class="self-start w-[460px] gap-4 p-5 bg-background text-foreground">
      <View testID="header" class="flex-row items-center gap-2">
        <View testID="start-mark" class="size-3 rounded-full bg-btn-info-bg" />
        <Text testID="title" class="text-[15px] leading-[20px] font-semibold text-foreground">{t("settings.appearance.language.label")}</Text>
      </View>
      <Text testID="description" class="text-start text-[13px] leading-[18px] text-foreground/70">{t("settings.appearance.language.description")}</Text>
      <View class="gap-2">
        <Row id="row-language" name={t("settings.appearance.language.select")} value={() => label(locale())} />
        <Row id="row-status" name="status" value={status} />
        <Row id="row-limit" name="limit" value={limit} />
        <Row id="row-spent" name="money" value={() => t("quota.value.spent", { spent: formatMoney(1234.5) })} />
        <Row id="row-compact" name="compact" value={() => formatCompactNumber(15400)} />
        <Row id="row-relative" name="relative" value={() => new RelativeTimeFormat(currentIntlLocale(), { numeric: "auto" }).format(-1, "day")} />
        <Row id="row-list" name="list" value={() => new ListFormat(currentIntlLocale()).format([label("en"), label("uk"), label("ar")])} />
      </View>
      <View testID="switcher" class="flex-row items-center gap-2">
        {SWITCHER.map((target) => (
          <Button
            testID={`switch-${target}`}
            variant="chip"
            size="sm"
            pressed={locale() === target}
            onPress={() => void setLocale(target)}
            label={label(target)}
          />
        ))}
      </View>
    </View>
  );
}
