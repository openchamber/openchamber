import { computed, Image, Picker, signal, Text, View } from "nsh";
import { Popover } from "nsh/base";

import type { ProjectEntry } from "@/lib/api/types";
import { isHexColor } from "@/lib/colorPresets";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { DROPDOWN_MENU_POPUP_CLASS } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { Input } from "./input/input";
import { ProjectPicture } from "./project-picture";
import { SettingsColorField } from "./settings-color-field";
import { SETTINGS_FIELD_LABEL_CLASS, SETTINGS_HELPER_CLASS, SettingsChipGroup } from "./settings-section";

type ProjectIconImage = { mime: string; updatedAt: number; source: "custom" | "auto" };

export type ProjectIdentityFormProject = Pick<ProjectEntry, "id" | "path" | "iconImage">;

export type ProjectIdentityFormState = {
  project: ProjectIdentityFormProject | null;
  name: string;
  setName: (name: string) => void;
  icon: string | null;
  setIcon: (icon: string | null) => void;
  color: string | null;
  setColor: (color: string | null) => void;
  iconBackground: string | null;
  setIconBackground: (background: string | null) => void;
  effectiveHasImageIcon: boolean;
  showImagePreview: boolean;
  hasPendingUploadImageIcon: boolean;
  pendingUploadIconPreviewUrl: string | null;
  setPreviewImageFailed: (failed: boolean) => void;
  currentIconImage: ProjectIconImage | null;
  hasCustomIcon: boolean;
  hasRemovableImageIcon: boolean;
  isUploadingIcon: boolean;
  isDiscoveringIcon: boolean;
  isRemovingCustomIcon: boolean;
  handleUploadIcon?: (file: File | null) => void;
  /** The identity form adapter picks, checks and previews the file itself; preferred over handleUploadIcon. */
  pickIcon?: () => Promise<void>;
  handleDiscoverIcon: () => Promise<void>;
  handleRemoveImageIcon: () => void;
};

export type ProjectIconChoice = { key: string; Icon: IconName; label: string };

export type ProjectSettingsHeaderProps = {
  form: ProjectIdentityFormState;
  projectIcons?: readonly ProjectIconChoice[];
  resolveProjectColor?: (color: string | null | undefined) => string | null;
  iconBackgroundForProjectColor?: (color: string | null) => string | null;
  projectIconImageSrc?: (project: ProjectIdentityFormProject) => string | null;
  testID?: string;
};

type IconMode = "symbol" | "image";

const ICON_FILE_TYPES = [{ name: "Images", extensions: ["png", "jpg", "jpeg", "svg"] }];

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function ProjectIconPreview(props: ProjectSettingsHeaderProps & { class: string }) {
  return () => {
    const { form } = props;
    const project = form.project;
    if (!project) return null;
    if (form.effectiveHasImageIcon && form.showImagePreview) {
      const shown = { ...project, iconImage: form.currentIconImage ?? project.iconImage };
      const src =
        form.hasPendingUploadImageIcon && form.pendingUploadIconPreviewUrl
          ? form.pendingUploadIconPreviewUrl
          : props.projectIconImageSrc?.(shown) ?? null;
      return (
        <View
          class={`items-center justify-center overflow-hidden rounded-[4px] ${props.class}`}
          style={form.iconBackground ? { backgroundColor: form.iconBackground } : undefined}
        >
          {src ? <Image src={src} accessibilityElementsHidden class="size-full" onError={() => form.setPreviewImageFailed(true)} /> : form.hasPendingUploadImageIcon ? null : <ProjectPicture project={shown} onError={() => form.setPreviewImageFailed(true)} />}
        </View>
      );
    }
    const color = props.resolveProjectColor?.(form.color) ?? null;
    const symbol = form.icon ? props.projectIcons?.find((entry) => entry.key === form.icon)?.Icon ?? null : null;
    return (
      <Image
        src={icons[symbol ?? "folder"]}
        accessibilityElementsHidden
        class={cx("tint-current", props.class, !color && "text-muted-foreground")}
        style={color ? { tintColor: color } : undefined}
      />
    );
  };
}

function ProjectAppearancePicker(props: ProjectSettingsHeaderProps & { onUploadClick: () => void }) {
  const mode = signal<IconMode>(props.form.effectiveHasImageIcon ? "image" : "symbol");
  const id = props.testID;

  const pickColor = (next: string) => {
    const color = next || null;
    props.form.setColor(color);
    props.form.setIconBackground(props.iconBackgroundForProjectColor?.(color) ?? null);
  };

  const pickSymbol = (key: string | null) => {
    props.form.setIcon(key);
    if (props.form.effectiveHasImageIcon) props.form.handleRemoveImageIcon();
  };

  return () => {
    const { form } = props;
    const legacyCss = form.color && !isHexColor(form.color) ? props.resolveProjectColor?.(form.color) ?? null : null;
    const symbols: { key: string | null; Icon: IconName; label: string }[] = [
      { key: null, Icon: "folder", label: t("settings.projects.appearance.symbolNone") },
      ...(props.projectIcons ?? []),
    ];
    return (
      <View class="flex-col gap-4">
        <View class="flex-col gap-2">
          <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.projects.appearance.color")}</Text>
          <SettingsColorField
            value={form.color ?? ""}
            onChange={pickColor}
            legacyCss={legacyCss}
            labels={{
              empty: t("settings.projects.appearance.colorNone"),
              swatch: (color: string) => t("settings.projects.appearance.colorSwatchAria", { color }),
              custom: t("settings.projects.appearance.colorCustomAria"),
              hex: t("settings.projects.appearance.colorHexAria"),
            }}
          />
        </View>
        <View class="flex-col gap-2">
          <View class="flex-row items-center justify-between gap-2">
            <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.projects.appearance.icon")}</Text>
            <SettingsChipGroup
              testID={part(id, "mode")}
              value={mode()}
              onChange={(next: IconMode) => mode.set(next)}
              accessibilityLabel={t("settings.projects.appearance.icon")}
              options={[
                { value: "symbol", label: t("settings.projects.appearance.mode.symbol") },
                { value: "image", label: t("settings.projects.appearance.mode.image") },
              ]}
            />
          </View>
          {mode() === "symbol" ? (
            <View class="grid grid-cols-8 gap-1">
              {symbols.map((entry) => {
                const selected = !form.effectiveHasImageIcon && form.icon === entry.key;
                return (
                  <View
                    testID={part(id, `symbol-${entry.key ?? "none"}`)}
                    role="button"
                    accessibilityLabel={entry.label}
                    accessibilityState={{ pressed: selected }}
                    onPress={() => pickSymbol(entry.key)}
                    class={cx(
                      "h-8 w-8 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-interactive-focus-ring transition-colors",
                      selected ? "bg-interactive-selection text-interactive-selection-foreground" : "text-foreground hover:bg-interactive-hover",
                    )}
                  >
                    <Icon name={entry.Icon} class="h-4 w-4" />
                  </View>
                );
              })}
            </View>
          ) : (
            <View class="flex-col gap-3">
              {form.effectiveHasImageIcon ? (
                <View class="flex-row items-center gap-3">
                  <View class="h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-tile-inset">
                    <ProjectIconPreview {...props} class="h-7 w-7" />
                  </View>
                  <Text class={SETTINGS_HELPER_CLASS}>{t("settings.projects.appearance.imageColorHint")}</Text>
                </View>
              ) : (
                <Text testID={part(id, "image-empty")} class={SETTINGS_HELPER_CLASS}>
                  {t("settings.projects.appearance.imageEmpty")}
                </Text>
              )}
              <View class="flex-row flex-wrap items-center gap-2">
                {!form.hasCustomIcon ? (
                  <>
                    <Button
                      testID={part(id, "upload")}
                      size="sm"
                      variant="outline"
                      onPress={props.onUploadClick}
                      disabled={form.isUploadingIcon}
                      label={form.isUploadingIcon ? t("settings.projects.page.actions.uploading") : t("settings.projects.page.actions.uploadIcon")}
                    />
                    <Button
                      testID={part(id, "discover")}
                      size="sm"
                      variant="outline"
                      onPress={() => void form.handleDiscoverIcon()}
                      disabled={form.isDiscoveringIcon}
                      label={form.isDiscoveringIcon ? t("settings.projects.page.actions.discovering") : t("settings.projects.page.actions.discoverFavicon")}
                    />
                  </>
                ) : null}
                {form.hasRemovableImageIcon ? (
                  <Button
                    testID={part(id, "remove")}
                    size="sm"
                    variant="ghost"
                    class="text-status-error"
                    onPress={form.handleRemoveImageIcon}
                    disabled={form.isRemovingCustomIcon}
                    label={form.isRemovingCustomIcon ? t("settings.projects.page.actions.removing") : t("settings.projects.page.actions.removeProjectIcon")}
                  />
                ) : null}
              </View>
            </View>
          )}
        </View>
      </View>
    );
  };
}

export function ProjectSettingsHeader(props: ProjectSettingsHeaderProps) {
  const id = props.testID;
  const pickerOpen = signal(false);
  const shown = computed(() => Boolean(props.form.project));

  const upload = async () => {
    if (props.form.pickIcon) return props.form.pickIcon();
    const [picked] = await Picker.pickFiles({ filters: ICON_FILE_TYPES });
    if (picked) props.form.handleUploadIcon?.(picked.file);
  };

  return () => {
    if (!shown()) return null;
    return (
      <View testID={id} class="min-w-0 flex-row items-center gap-3">
        <Popover
          testID={part(id, "appearance-popup")}
          open={pickerOpen()}
          onOpenChange={({ open }) => pickerOpen.set(open)}
          placement="bottom"
          align="start"
          offset={6}
          accessibilityLabel={t("settings.projects.header.appearanceAria")}
          popupClass={`${DROPDOWN_MENU_POPUP_CLASS} w-[360px] p-3`}
          trigger={
            <View
              testID={part(id, "appearance")}
              role="button"
              accessibilityLabel={t("settings.projects.header.appearanceAria")}
              tooltip={<Text>{t("settings.projects.header.appearanceAria")}</Text>}
              class={cx(
                "relative h-12 w-12 shrink-0 items-center justify-center rounded-xl hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-interactive-focus-ring",
                pickerOpen() ? "bg-interactive-selection" : "bg-tile-inset",
              )}
            >
              <ProjectIconPreview {...props} class="h-6 w-6" />
              <View
                accessibilityElementsHidden
                class="absolute -bottom-1 -end-1 h-[18px] w-[18px] items-center justify-center rounded-full border border-interactive-border bg-background text-muted-foreground"
              >
                <Icon name="pencil" class="h-2.5 w-2.5" />
              </View>
            </View>
          }
        >
          <ProjectAppearancePicker {...props} onUploadClick={() => void upload()} />
        </Popover>
        <View class="min-w-0 flex-1 flex-col gap-0.5">
          <Input
            testID={part(id, "name")}
            size="compact"
            bare
            value={props.form.name}
            onChange={(next) => props.form.setName(next)}
            placeholder={t("settings.projects.page.field.projectNamePlaceholder")}
            label={t("settings.projects.page.field.projectName")}
            class="-ms-2 w-full max-w-[384px] rounded-[7px] bg-transparent px-2 hover:bg-interactive-hover hover:inset-ring-[0.5px] hover:inset-ring-foreground/16 dark:hover:inset-ring-foreground/14 focus-within:bg-transparent! focus-within:inset-ring! focus-within:inset-ring-foreground/26! hover:shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] focus-within:shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:hover:shadow-[inset_0_0.5px_0_0_color-mix(in_srgb,var(--foreground)_8%,transparent),0_1px_2px_rgba(0,0,0,0.4)] dark:focus-within:shadow-[inset_0_0.5px_0_0_color-mix(in_srgb,var(--foreground)_8%,transparent),0_1px_2px_rgba(0,0,0,0.4)]"
            inputClass="text-start text-[14px] font-semibold leading-[17px]"
          />
          <Text
            testID={part(id, "path")}
            class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
            tooltip={<Text>{props.form.project?.path}</Text>}
          >
            {props.form.project?.path}
          </Text>
        </View>
      </View>
    );
  };
}
