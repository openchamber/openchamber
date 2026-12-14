import { cleanup, effect, signal, untracked } from "nsh";

import type { ProjectIdentitySaveData } from "@/components/sections/projects/useProjectIdentityForm";
import type { ProjectEntry } from "@/lib/api/types";
import { parseModelIdentifier } from "@/lib/modelIdentifier";

import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import { createProjectIconPicker } from "./icon-picker";

type Identity = ProjectIdentitySaveData;
type PreparedIcon = ReturnType<ReturnType<typeof createProjectIconPicker>["pending"]>;
type SaveOptions = { silent?: boolean; skipIconChanges?: boolean };
type SaveSnapshot = {
  entry: ProjectEntry;
  draft: Identity;
  pending: PreparedIcon;
  pendingRemoveImageIcon: boolean;
  sameRuntime: () => boolean;
  current: () => boolean;
};
type IconChangeResult = { ok: true; skipped?: boolean } | { ok: false; error?: string };
type IconNotice = "unsupported" | "empty" | "tooLarge" | "uploadFailed" | "removeFailed" | "discoverFailed" | "updated" | "removed" | "discovered" | "alreadySet";
type Options = {
  project: () => ProjectEntry;
  imageFilterLabel: () => string;
  uploadIcon: (id: string, file: File, mime: string) => Promise<IconChangeResult>;
  removeIcon: (id: string) => Promise<IconChangeResult>;
  discoverIcon: (id: string) => Promise<IconChangeResult>;
  report: (notice: IconNotice, detail?: string) => void;
};

const HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

const fromProject = (project: ProjectEntry): Identity => ({
  label: project.label ?? "",
  icon: project.icon ?? null,
  color: project.color ?? null,
  iconBackground: project.iconBackground ?? null,
  defaultAgent: project.defaultAgent ?? null,
  defaultModel: project.defaultModel ?? null,
  defaultVariant: project.defaultVariant ?? null,
});

const sameIdentity = (a: Identity, b: Identity) =>
  a.label === b.label && a.icon === b.icon && a.color === b.color && a.iconBackground === b.iconBackground
  && a.defaultAgent === b.defaultAgent && a.defaultModel === b.defaultModel && a.defaultVariant === b.defaultVariant;

const failed = (): IconChangeResult => ({ ok: false });

export function createProjectIdentityForm(options: Options) {
  const { project } = options;
  const initial = untracked(project);
  let runtime = untracked(getRuntimeKey);
  let projectId = initial.id;
  let authoritative = fromProject(initial);
  let version = 0;
  let imageVersion = initial.iconImage?.updatedAt;
  const identity = signal(authoritative);
  const removing = signal(false);
  const previewFailed = signal(false);
  const busy = signal<"upload" | "remove" | "discover" | null>(null);
  const picker = createProjectIconPicker(() => project().id, options.imageFilterLabel);

  effect(() => {
    const next = project();
    const key = getRuntimeKey();
    const incoming = fromProject(next);
    const changedTarget = next.id !== projectId || key !== runtime;
    if (changedTarget) {
      version += 1;
      projectId = next.id;
      runtime = key;
      picker.clear();
      removing.set(false);
      busy.set(null);
    }
    if (changedTarget || next.iconImage?.updatedAt !== imageVersion) {
      imageVersion = next.iconImage?.updatedAt;
      previewFailed.set(false);
    }
    const draft = untracked(identity);
    if (changedTarget || sameIdentity(draft, authoritative) || sameIdentity(draft, incoming)) {
      authoritative = incoming;
      if (!sameIdentity(draft, incoming)) identity.set(incoming);
    }
  });
  cleanup(() => { version += 1; });

  const change = (patch: Partial<Identity>) => identity.update((state) => ({ ...state, ...patch }));
  const captureTarget = (id: string) => {
    const started = version;
    const sameRuntime = captureRuntimeInstance();
    return () => started === version && project().id === id && sameRuntime();
  };

  const pickIcon = async () => {
    if (untracked(busy)) return;
    const id = untracked(project).id;
    const current = captureTarget(id);
    const result = await picker.pick();
    if (!current()) return;
    if (result === "picked") {
      removing.set(false);
      previewFailed.set(false);
    } else if (result !== "cancelled") {
      options.report(result === "unavailable" ? "uploadFailed" : result);
    }
  };

  const handleRemoveImageIcon = () => {
    if (untracked(busy)) return;
    picker.clear();
    removing.set(Boolean(untracked(project).iconImage));
    previewFailed.set(false);
  };

  const handleDiscoverIcon = async () => {
    if (untracked(busy)) return;
    const id = untracked(project).id;
    const current = captureTarget(id);
    picker.clear();
    removing.set(false);
    previewFailed.set(false);
    busy.set("discover");
    const result = await options.discoverIcon(id).catch(failed);
    if (!current()) return;
    busy.set(null);
    if (!result.ok) options.report("discoverFailed", result.error);
    else options.report(result.skipped ? "alreadySet" : "discovered");
  };

  const prepareSaveData = async (snapshot: SaveSnapshot, { silent, skipIconChanges }: SaveOptions = {}): Promise<Identity | null> => {
    const { entry, draft, pending, pendingRemoveImageIcon, sameRuntime, current } = snapshot;
    const label = draft.label.trim();
    if (!label || !sameRuntime() || (current() && !skipIconChanges && untracked(busy))) return null;
    const remove = pendingRemoveImageIcon && Boolean(entry.iconImage);
    if (pending && !skipIconChanges) {
      if (current()) busy.set("upload");
      const result = await options.uploadIcon(entry.id, pending.file, pending.mime).catch(failed);
      if (!sameRuntime()) return null;
      if (current()) busy.set(null);
      if (!result.ok) {
        options.report("uploadFailed", result.error);
        return null;
      }
      if (current() && untracked(picker.pending) === pending) picker.clear();
      if (!silent) options.report("updated");
    } else if (remove && !skipIconChanges) {
      if (current()) busy.set("remove");
      const result = await options.removeIcon(entry.id).catch(failed);
      if (!sameRuntime()) return null;
      if (current()) busy.set(null);
      if (!result.ok) {
        options.report("removeFailed", result.error);
        return null;
      }
      if (current()) {
        removing.set(false);
        if (untracked(identity).iconBackground === draft.iconBackground) change({ iconBackground: null });
      }
      if (!silent) options.report("removed");
    }
    const background = remove ? null : draft.iconBackground?.trim();
    return {
      ...draft, label,
      iconBackground: background && HEX_COLOR.test(background) ? background.toLowerCase() : null,
      defaultVariant: draft.defaultModel ? draft.defaultVariant : null,
    };
  };

  return () => {
    const entry = project();
    const draft = identity();
    const pending = picker.pending();
    const pendingRemoveImageIcon = removing();
    const effectiveHasImageIcon = !!pending || !!entry.iconImage && !pendingRemoveImageIcon;
    const stored = fromProject(entry);
    const snapshot = {
      entry, draft, pending, pendingRemoveImageIcon,
      sameRuntime: captureRuntimeInstance(),
      current: captureTarget(entry.id),
    };
    return {
      project: entry,
      projectId: entry.id,
      name: draft.label,
      icon: draft.icon,
      color: draft.color,
      iconBackground: draft.iconBackground,
      defaultAgent: draft.defaultAgent ?? undefined,
      defaultVariant: draft.defaultVariant ?? undefined,
      parsedDefaultModel: parseModelIdentifier(draft.defaultModel ?? undefined) ?? { providerId: "", modelId: "" },
      setName: (label: string) => change({ label }),
      setIcon: (icon: string | null) => change({ icon }),
      setColor: (color: string | null) => change({ color }),
      setIconBackground: (iconBackground: string | null) => change({ iconBackground }),
      setDefaultAgent: (defaultAgent: string | undefined) => change({ defaultAgent: defaultAgent ?? null }),
      handleDefaultVariantChange: (defaultVariant: string | undefined) => change({ defaultVariant: defaultVariant ?? null }),
      handleDefaultModelChange: (providerId: string, modelId: string) =>
        change({ defaultModel: providerId && modelId ? `${providerId}/${modelId}` : null, defaultVariant: null }),
      currentIconImage: entry.iconImage ?? null,
      hasCustomIcon: entry.iconImage?.source === "custom",
      effectiveHasImageIcon,
      hasRemovableImageIcon: effectiveHasImageIcon,
      showImagePreview: effectiveHasImageIcon && !previewFailed(),
      setPreviewImageFailed: (value: boolean) => {
        if (project().id === entry.id && project().iconImage?.updatedAt === entry.iconImage?.updatedAt && picker.pending() === pending) {
          previewFailed.set(value);
        }
      },
      hasPendingUploadImageIcon: !!pending,
      pendingUploadIconPreviewUrl: pending?.preview ?? null,
      pendingUploadIconFile: pending?.file ?? null,
      pendingRemoveImageIcon,
      isDiscoveringIcon: busy() === "discover",
      isRemovingCustomIcon: busy() === "remove",
      isUploadingIcon: busy() === "upload",
      hasChanges: !sameIdentity({ ...draft, label: draft.label.trim() }, { ...stored, label: stored.label.trim() }) || !!pending || pendingRemoveImageIcon,
      pickIcon,
      handleDiscoverIcon,
      handleRemoveImageIcon,
      prepareSaveData: (options?: SaveOptions) => prepareSaveData(snapshot, options),
    };
  };
}
