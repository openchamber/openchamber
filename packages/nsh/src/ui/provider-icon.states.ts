export type ProviderIconVariant = "line" | "fill";

export type ProviderIconTint = "foreground" | "muted";

export type ProviderIconSize = "size-3" | "size-3.5" | "size-4";

export type ProviderIconState = {
  id: string;
  label: string;
  provider: "github" | "gitlab" | "acme" | "sourcehut";
  icon: {
    sprite?: string;
    filledSprite?: string;
    path?: string;
  };
  variant: ProviderIconVariant;
  tint: ProviderIconTint;
  size: ProviderIconSize;
  tintToggle?: boolean;
};

export const providerIconStates: ProviderIconState[] = [
  {
    id: "provider-icon-github-line",
    label: "GitHub line",
    provider: "github",
    icon: { sprite: "github", filledSprite: "github-fill" },
    variant: "line",
    tint: "foreground",
    size: "size-4",
  },
  {
    id: "provider-icon-github-fill",
    label: "GitHub fill",
    provider: "github",
    icon: { sprite: "github", filledSprite: "github-fill" },
    variant: "fill",
    tint: "foreground",
    size: "size-4",
  },
  {
    id: "provider-icon-github-muted",
    label: "GitHub muted",
    provider: "github",
    icon: { sprite: "github", filledSprite: "github-fill" },
    variant: "line",
    tint: "muted",
    size: "size-3.5",
    tintToggle: true,
  },
  {
    id: "provider-icon-github-small",
    label: "GitHub small",
    provider: "github",
    icon: { sprite: "github", filledSprite: "github-fill" },
    variant: "line",
    tint: "foreground",
    size: "size-3",
  },
  {
    id: "provider-icon-gitlab-fill",
    label: "GitLab fill keeps line mark",
    provider: "gitlab",
    icon: { sprite: "gitlab" },
    variant: "fill",
    tint: "foreground",
    size: "size-4",
  },
  {
    id: "provider-icon-acme-path",
    label: "Acme served path",
    provider: "acme",
    icon: { path: "M12 2L2 22h20L12 2z" },
    variant: "line",
    tint: "foreground",
    size: "size-4",
  },
  {
    id: "provider-icon-acme-broken-sprite-path",
    label: "Broken sprite, served path",
    provider: "acme",
    icon: { sprite: "no-such-icon", path: "M12 2L2 22h20L12 2z" },
    variant: "line",
    tint: "foreground",
    size: "size-4",
  },
  {
    id: "provider-icon-acme-broken-sprite",
    label: "Broken sprite, no path",
    provider: "acme",
    icon: { sprite: "no-such-icon" },
    variant: "line",
    tint: "foreground",
    size: "size-4",
  },
  {
    id: "provider-icon-acme-no-icon",
    label: "No sprite or path",
    provider: "acme",
    icon: {},
    variant: "line",
    tint: "foreground",
    size: "size-4",
  },
  {
    id: "provider-icon-sourcehut",
    label: "Unknown provider",
    provider: "sourcehut",
    icon: { sprite: "git-branch" },
    variant: "line",
    tint: "foreground",
    size: "size-4",
  },
];
