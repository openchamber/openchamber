import React from 'react';
import { toast } from '@/components/ui';
import { parseModelIdentifier, type ParsedModelIdentifier } from '@/lib/modelIdentifier';
import { useI18n } from '@/lib/i18n';
import type { ProjectEntry } from '@/lib/api/types';
import { useProjectsStore, resolveUploadMime } from '@/stores/useProjectsStore';

export type ProjectIdentitySaveData = {
  label: string;
  icon: string | null;
  color: string | null;
  iconBackground: string | null;
  defaultAgent: string | null;
  defaultModel: string | null;
  defaultVariant: string | null;
};

type EditableProject = Pick<
  ProjectEntry,
  'id' | 'label' | 'icon' | 'color' | 'iconBackground' | 'defaultAgent' | 'defaultModel' | 'defaultVariant' | 'iconImage' | 'path'
>;

type ProjectIdentity = {
  label: string;
  icon: string | null;
  color: string | null;
  iconBackground: string | null;
  defaultAgent: string | undefined;
  defaultModel: string | undefined;
  defaultVariant: string | undefined;
};

const EMPTY_IDENTITY: ProjectIdentity = { label: '', icon: null, color: null, iconBackground: null, defaultAgent: undefined, defaultModel: undefined, defaultVariant: undefined };

const identityOf = (project: EditableProject): ProjectIdentity => ({
  label: project.label ?? '',
  icon: project.icon ?? null,
  color: project.color ?? null,
  iconBackground: project.iconBackground ?? null,
  defaultAgent: project.defaultAgent,
  defaultModel: project.defaultModel,
  defaultVariant: project.defaultVariant,
});

const sameIdentity = (left: ProjectIdentity, right: ProjectIdentity): boolean => (
  left.label === right.label
  && left.icon === right.icon
  && left.color === right.color
  && left.iconBackground === right.iconBackground
  && left.defaultAgent === right.defaultAgent
  && left.defaultModel === right.defaultModel
  && left.defaultVariant === right.defaultVariant
);

export const useProjectIdentityForm = (project: EditableProject) => {
  const { t } = useI18n();
  const uploadProjectIcon = useProjectsStore((state) => state.uploadProjectIcon);
  const removeProjectIcon = useProjectsStore((state) => state.removeProjectIcon);
  const discoverProjectIcon = useProjectsStore((state) => state.discoverProjectIcon);
  const currentIconImage = useProjectsStore((state) =>
    state.projects.find((entry) => entry.id === project.id)?.iconImage ?? null,
  );

  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState<string | null>(null);
  const [color, setColor] = React.useState<string | null>(null);
  const [iconBackground, setIconBackground] = React.useState<string | null>(null);
  const [defaultAgent, setDefaultAgent] = React.useState<string | undefined>(undefined);
  const [defaultModel, setDefaultModel] = React.useState<string | undefined>(undefined);
  const [defaultVariant, setDefaultVariant] = React.useState<string | undefined>(undefined);
  const [isUploadingIcon, setIsUploadingIcon] = React.useState(false);
  const [isRemovingCustomIcon, setIsRemovingCustomIcon] = React.useState(false);
  const [isDiscoveringIcon, setIsDiscoveringIcon] = React.useState(false);
  const [pendingRemoveImageIcon, setPendingRemoveImageIcon] = React.useState(false);
  const [pendingUploadIconFile, setPendingUploadIconFile] = React.useState<File | null>(null);
  const [pendingUploadIconPreviewUrl, setPendingUploadIconPreviewUrl] = React.useState<string | null>(null);
  const [previewImageFailed, setPreviewImageFailed] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const clearPendingUploadIcon = React.useCallback(() => {
    setPendingUploadIconFile(null);
    setPendingUploadIconPreviewUrl((previousUrl) => {
      if (previousUrl) {
        URL.revokeObjectURL(previousUrl);
      }
      return null;
    });
  }, []);

  const projectId = project.id;

  const formIdentityRef = React.useRef<ProjectIdentity>(EMPTY_IDENTITY);
  formIdentityRef.current = { label: name, icon, color, iconBackground, defaultAgent, defaultModel, defaultVariant };
  const seededRef = React.useRef<{ projectId: string | null; identity: ProjectIdentity }>({ projectId: null, identity: EMPTY_IDENTITY });

  React.useEffect(() => {
    const incoming = identityOf(project);
    const seeded = seededRef.current;
    const switchedProject = seeded.projectId !== project.id;
    if (!switchedProject) {
      if (sameIdentity(formIdentityRef.current, incoming)) {
        seededRef.current = { projectId: project.id, identity: incoming };
        return;
      }
      if (!sameIdentity(formIdentityRef.current, seeded.identity)) {
        return;
      }
    }
    seededRef.current = { projectId: project.id, identity: incoming };
    setName(incoming.label);
    setIcon(incoming.icon);
    setColor(incoming.color);
    setIconBackground(incoming.iconBackground);
    setDefaultAgent(incoming.defaultAgent);
    setDefaultModel(incoming.defaultModel);
    setDefaultVariant(incoming.defaultVariant);
    if (switchedProject) {
      setPendingRemoveImageIcon(false);
      clearPendingUploadIcon();
      setPreviewImageFailed(false);
    }
  }, [project, clearPendingUploadIcon]);

  React.useEffect(() => {
    return () => {
      clearPendingUploadIcon();
    };
  }, [clearPendingUploadIcon]);

  const parsedDefaultModel = React.useMemo((): ParsedModelIdentifier => {
    const parsed = parseModelIdentifier(defaultModel);
    return parsed ?? { providerId: '', modelId: '' };
  }, [defaultModel]);

  const hasStoredImageIcon = Boolean(project.iconImage);
  const hasPendingUploadImageIcon = Boolean(pendingUploadIconFile && pendingUploadIconPreviewUrl);
  const hasCustomIcon = project.iconImage?.source === 'custom';
  const effectiveHasImageIcon = (hasStoredImageIcon && !pendingRemoveImageIcon) || hasPendingUploadImageIcon;
  const hasRemovableImageIcon = effectiveHasImageIcon;
  const showStoredImagePreview = hasStoredImageIcon && !pendingRemoveImageIcon;
  const showImagePreview = !previewImageFailed && (hasPendingUploadImageIcon || showStoredImagePreview);

  const hasChanges = (
    name.trim() !== (project.label ?? '').trim()
    || icon !== (project.icon ?? null)
    || color !== (project.color ?? null)
    || iconBackground !== (project.iconBackground ?? null)
    || (defaultAgent ?? undefined) !== (project.defaultAgent ?? undefined)
    || (defaultModel ?? undefined) !== (project.defaultModel ?? undefined)
    || (defaultVariant ?? undefined) !== (project.defaultVariant ?? undefined)
    || pendingRemoveImageIcon
    || Boolean(pendingUploadIconFile)
  );

  const handleDefaultModelChange = React.useCallback((providerId: string, modelId: string) => {
    setDefaultModel(providerId && modelId ? `${providerId}/${modelId}` : undefined);
    setDefaultVariant(undefined);
  }, []);

  const handleDefaultVariantChange = React.useCallback((variant: string | undefined) => {
    setDefaultVariant(variant);
  }, []);

  const handleUploadIcon = React.useCallback((file: File | null) => {
    if (!file || isUploadingIcon) {
      return;
    }

    const mime = resolveUploadMime(file);
    if (!mime) {
      toast.error(t('settings.projects.page.toast.iconUnsupportedFormat'));
      return;
    }
    if (!Number.isFinite(file.size) || file.size <= 0) {
      toast.error(t('settings.projects.page.toast.iconEmpty'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(t('settings.projects.page.toast.iconTooLarge'));
      return;
    }

    setPendingRemoveImageIcon(false);
    setPreviewImageFailed(false);
    setPendingUploadIconFile(file);
    setPendingUploadIconPreviewUrl((previousUrl) => {
      if (previousUrl) {
        URL.revokeObjectURL(previousUrl);
      }
      return URL.createObjectURL(file);
    });
  }, [isUploadingIcon, t]);

  const handleRemoveImageIcon = React.useCallback(() => {
    if (!hasRemovableImageIcon || isRemovingCustomIcon) {
      return;
    }

    if (hasPendingUploadImageIcon) {
      clearPendingUploadIcon();
    }
    if (hasStoredImageIcon) {
      setPendingRemoveImageIcon(true);
    } else {
      setPendingRemoveImageIcon(false);
    }
    setPreviewImageFailed(false);
  }, [
    clearPendingUploadIcon,
    hasPendingUploadImageIcon,
    hasRemovableImageIcon,
    hasStoredImageIcon,
    isRemovingCustomIcon,
  ]);

  const handleDiscoverIcon = React.useCallback(async () => {
    if (isDiscoveringIcon) {
      return;
    }

    clearPendingUploadIcon();
    setPendingRemoveImageIcon(false);
    setPreviewImageFailed(false);

    setIsDiscoveringIcon(true);
    try {
      const result = await discoverProjectIcon(project.id);
      if (!result.ok) {
        toast.error(result.error || t('settings.projects.page.toast.discoverIconFailed'));
        return;
      }
      if (result.skipped) {
        toast.success(t('settings.projects.page.toast.customIconAlreadySet'));
        return;
      }
      toast.success(t('settings.projects.page.toast.iconDiscovered'));
    } finally {
      setIsDiscoveringIcon(false);
    }
  }, [clearPendingUploadIcon, discoverProjectIcon, isDiscoveringIcon, project, t]);

  const prepareSaveData = React.useCallback(async ({ skipIconChanges }: { skipIconChanges: boolean }): Promise<ProjectIdentitySaveData | null> => {
    const trimmed = name.trim();
    if (!trimmed) {
      return null;
    }

    if (pendingUploadIconFile && !skipIconChanges) {
      setIsUploadingIcon(true);
      const uploadResult = await uploadProjectIcon(project.id, pendingUploadIconFile);
      setIsUploadingIcon(false);
      if (!uploadResult.ok) {
        toast.error(uploadResult.error || t('settings.projects.page.toast.uploadIconFailed'));
        return null;
      }
      // The form may show another project by now.
      if (seededRef.current.projectId === project.id) {
        clearPendingUploadIcon();
        setPendingRemoveImageIcon(false);
      }
    }

    const willRemoveImageIcon = pendingRemoveImageIcon && Boolean(project.iconImage);

    if (willRemoveImageIcon && !skipIconChanges) {
      setIsRemovingCustomIcon(true);
      const removeResult = await removeProjectIcon(project.id);
      setIsRemovingCustomIcon(false);
      if (!removeResult.ok) {
        toast.error(removeResult.error || t('settings.projects.page.toast.removeIconFailed'));
        return null;
      }
      if (seededRef.current.projectId === project.id) {
        setPendingRemoveImageIcon(false);
        setIconBackground(null);
      }
    }

    return {
      label: trimmed,
      icon,
      color,
      iconBackground: willRemoveImageIcon ? null : iconBackground,
      defaultAgent: defaultAgent ?? null,
      defaultModel: defaultModel ?? null,
      defaultVariant: defaultModel ? defaultVariant ?? null : null,
    };
  }, [
    clearPendingUploadIcon,
    color,
    defaultAgent,
    defaultModel,
    defaultVariant,
    icon,
    iconBackground,
    name,
    pendingRemoveImageIcon,
    pendingUploadIconFile,
    project,
    removeProjectIcon,
    t,
    uploadProjectIcon,
  ]);

  React.useEffect(() => {
    setPreviewImageFailed(false);
  }, [projectId, currentIconImage?.updatedAt]);

  return {
    projectId,
    name,
    setName,
    icon,
    setIcon,
    color,
    setColor,
    iconBackground,
    setIconBackground,
    defaultAgent,
    setDefaultAgent,
    defaultVariant,
    parsedDefaultModel,
    handleDefaultModelChange,
    handleDefaultVariantChange,
    isUploadingIcon,
    isRemovingCustomIcon,
    isDiscoveringIcon,
    pendingRemoveImageIcon,
    pendingUploadIconFile,
    pendingUploadIconPreviewUrl,
    setPreviewImageFailed,
    hasPendingUploadImageIcon,
    hasCustomIcon,
    effectiveHasImageIcon,
    hasRemovableImageIcon,
    showImagePreview,
    fileInputRef,
    handleUploadIcon,
    handleRemoveImageIcon,
    handleDiscoverIcon,
    hasChanges,
    prepareSaveData,
    currentIconImage,
    project,
  };
};
