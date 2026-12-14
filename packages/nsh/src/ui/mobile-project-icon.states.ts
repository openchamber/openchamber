import type { MobileProjectIconProps } from "./mobile-project-icon";

type MobileProjectIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: MobileProjectIconProps;
  imageResponse?: "ready" | "pending" | "missing" | "invalid";
  iconColorToken?: "syntax-keyword";
  projectLabel?: string;
};

export const mobileProjectIconPng =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPwqr+AFTEMLQkA0pFmQeiQS3sAAAAASUVORK5CYII=";
export const mobileProjectIconImageUrl = `data:image/png;base64,${mobileProjectIconPng}`;

const color = "#f76b15";
const customImage = { mime: "image/png", updatedAt: 1, source: "custom" } as const;
const gamepad = { icon: "gamepad", color, iconBackground: color };

function frame(
  name: string,
  props: Omit<MobileProjectIconProps, "project"> & { project?: Omit<MobileProjectIconProps["project"], "id"> },
  options?: Pick<MobileProjectIconState, "imageResponse" | "iconColorToken" | "projectLabel"> & { width?: number; direction?: "rtl" },
): MobileProjectIconState {
  const id = `mobile-project-icon-${name}`;
  return {
    id,
    width: options?.width ?? 320,
    direction: options?.direction ?? "ltr",
    props: { ...props, project: { id, ...props.project } },
    imageResponse: options?.imageResponse,
    iconColorToken: options?.iconColorToken,
    projectLabel: options?.projectLabel,
  };
}

export const mobileProjectIconStates: readonly MobileProjectIconState[] = [
  frame("base", {}),
  frame("folder-xs", { size: "xs" }),
  frame("unknown", { project: { icon: "unknown", color: "unknown", iconBackground: color } }),
  frame("folder-tinted", { project: { color } }),
  frame("symbol-xs", { size: "xs", iconName: "gamepad", project: gamepad }),
  frame("symbol-md", { size: "md", iconName: "gamepad", project: gamepad }),
  frame("symbol-legacy-color", {
    iconName: "rocket",
    project: { icon: "rocket", color: "keyword" },
  }, { iconColorToken: "syntax-keyword" }),
  frame("image-xs", {
    size: "xs",
    iconName: "gamepad",
    iconImageUrl: mobileProjectIconImageUrl,
    project: { ...gamepad, iconImage: customImage },
  }, { imageResponse: "ready" }),
  frame("image-md", {
    iconImageUrl: mobileProjectIconImageUrl,
    project: { ...gamepad, iconImage: customImage },
  }, { imageResponse: "ready" }),
  frame("loading-md", {
    iconName: "gamepad",
    project: { icon: "gamepad", iconBackground: color, iconImage: customImage },
  }, { imageResponse: "pending" }),
  frame("loading-xs", {
    size: "xs",
    iconName: "gamepad",
    project: { ...gamepad, iconImage: customImage },
  }, { imageResponse: "pending" }),
  frame("failed-md", {
    iconName: "gamepad",
    project: { ...gamepad, iconImage: customImage },
  }, { imageResponse: "missing" }),
  frame("failed-xs", {
    size: "xs",
    iconName: "gamepad",
    project: { icon: "gamepad", iconBackground: color, iconImage: customImage },
  }, { imageResponse: "missing" }),
  frame("invalid-xs", {
    size: "xs",
    iconName: "gamepad",
    iconImageUrl: "data:image/png;base64,aW52YWxpZA==",
    project: { ...gamepad, iconImage: customImage },
  }, { imageResponse: "invalid" }),
  frame("unversioned-image-xs", {
    size: "xs",
    iconName: "gamepad",
    project: { ...gamepad, iconImage: { ...customImage, updatedAt: 0 } },
  }),
  frame("narrow", {
    iconImageUrl: mobileProjectIconImageUrl,
    project: { iconImage: { ...customImage, source: "auto" } },
  }, { width: 48, imageResponse: "ready" }),
  frame("rtl", {
    size: "xs",
    iconName: "gamepad",
    project: { icon: "gamepad" },
  }, { width: 440, direction: "rtl", projectLabel: "منصة تطوير المشاريع والتجارب البرمجية المشتركة" }),
];
