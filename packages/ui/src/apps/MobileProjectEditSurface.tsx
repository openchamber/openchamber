import React from 'react';
import { RiCheckLine, RiDeleteBinLine, RiFolder6Line } from '@remixicon/react';

import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { useBackLayerDismiss } from '@/hooks/useBackLayerDismiss';
import { useI18n } from '@/lib/i18n';
import { PROJECT_ICONS, PROJECT_ICON_MAP, ProjectIconImage, iconBackgroundForProjectColor, resolveProjectColor } from '@/lib/projectMeta';
import { CustomColorPicker } from '@/components/sections/shared/SettingsColorField';
import { COLOR_PRESETS, isHexColor } from '@/lib/colorPresets';
import { cn } from '@/lib/utils';
import { normalizePath as normalizePathImpl } from '@/lib/pathNormalization';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { SpaceRow } from '@/components/session/spaces/SpaceRow';
import { spacesOfProject, useSpacesJourneyRead } from '@/lib/spaces/spaces-store';
import { useGitStore } from '@/stores/useGitStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { WorktreeMetadata } from '@/types/worktree';
import { useWorktreeRemoving } from '@/lib/worktrees/worktreeRemovalState';

import { MobileDeleteWorktreeDialog } from './MobileDeleteWorktreeDialog';
import { MobileFullscreenSurface } from './MobileFullscreenSurface';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

type MobileEditableProject = {
  id: string;
  label: string;
  path: string;
  icon?: string | null;
  color?: string | null;
  iconImage?: { mime: string; updatedAt: number; source: 'custom' | 'auto' } | null;
  iconBackground?: string | null;
};

const NO_WORKTREES: readonly WorktreeMetadata[] = [];

const ICON_OPTION_CLASS = 'flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground active:text-foreground forced-colors:border';
const ICON_OPTION_SELECTED_CLASS = 'bg-interactive-selection text-interactive-selection-foreground hover:text-interactive-selection-foreground active:text-interactive-selection-foreground forced-colors:border-[Highlight]';

type MobileProjectEditSurfaceProps = {
  open: boolean;
  project: MobileEditableProject | null;
  onClose: () => void;
};

const MobileProjectSpaces: React.FC<{ projectPath: string }> = ({ projectPath }) => {
  const { t } = useI18n();
  const { journey } = useSpacesJourneyRead();
  const spaces = journey ? spacesOfProject(journey, projectPath) : [];
  return (
    <div className="flex flex-col gap-2">
      <label className="typography-ui-label font-medium text-foreground">{t('mobile.projectEdit.spacesTitle')}</label>
      {journey !== null && spaces.length === 0 ? <p className="typography-meta text-muted-foreground">{t('spaces.page.empty')}</p> : null}
      {spaces.map((entry) => <SpaceRow key={entry.id} entry={entry} actions="sheet" />)}
    </div>
  );
};

const normalizePath = (value: string | null | undefined): string => normalizePathImpl(value) ?? '';

const WorktreeRow: React.FC<{
  worktree: WorktreeMetadata;
  onDelete: () => void;
}> = ({ worktree, onDelete }) => {
  const { t } = useI18n();
  const label = worktree.branch || worktree.label || worktree.path;
  const removing = useWorktreeRemoving(worktree.path);
  return (
    <div
      className={cn(
        'oc-tile flex items-center gap-2 rounded-xl py-1.5 ps-3 pe-1.5 transition-opacity',
        removing && 'opacity-60',
      )}
      aria-busy={removing || undefined}
    >
      {removing ? (
        <span className="inline-flex shrink-0 text-muted-foreground" role="status" aria-label={t('sessions.sidebar.group.worktreeRemoving')}>
          <Icon name="loader-4" className="size-4 animate-spin" />
        </span>
      ) : (
        <Icon name="git-branch" className="size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="block min-w-0 flex-1 truncate typography-ui-label text-foreground">{label}</span>
      <button
        type="button"
        disabled={removing}
        className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-[var(--error-text)] active:text-[var(--error-text)] disabled:invisible"
        aria-label={t('mobile.projectEdit.deleteWorktreeAria', { label })}
        onClick={onDelete}
        style={{ touchAction: 'manipulation' }}
      >
        <RiDeleteBinLine className="size-4" />
      </button>
    </div>
  );
};

export const MobileProjectEditSurface: React.FC<MobileProjectEditSurfaceProps> = ({
  open,
  project,
  onClose,
}) => {
  const { t } = useI18n();
  const { currentTheme } = useThemeSystem();
  const isolatedSpacesEnabled = useUIStore((state) => state.isolatedSpacesEnabled);
  const updateProjectMeta = useProjectsStore((state) => state.updateProjectMeta);
  const discoverProjectIcon = useProjectsStore((state) => state.discoverProjectIcon);
  const removeProjectIcon = useProjectsStore((state) => state.removeProjectIcon);
  const currentIconImage = useProjectsStore((state) =>
    project ? state.projects.find((entry) => entry.id === project.id)?.iconImage ?? null : null,
  );

  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState<string | null>(null);
  const [color, setColor] = React.useState<string | null>(null);
  const nameFieldId = React.useId();
  const [isDiscovering, setIsDiscovering] = React.useState(false);
  const [worktreeToDelete, setWorktreeToDelete] = React.useState<WorktreeMetadata | null>(null);

  const projectId = project?.id ?? null;
  useBackLayerDismiss(open, onClose);

  React.useEffect(() => {
    if (!open || !project) return;
    setName(project.label);
    setIcon(project.icon ?? null);
    setColor(project.color ?? null);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId]);

  const projectPath = normalizePath(project?.path);
  const worktrees = useSessionUIStore((state) => (projectPath ? state.availableWorktreesByProject.get(projectPath) : undefined)) ?? NO_WORKTREES;
  const isGitRepo = useGitStore((state) => (projectPath ? state.directories.get(projectPath)?.isGitRepo : undefined)) ?? worktrees.length > 0;

  const handleSave = () => {
    if (!project) return;
    const trimmed = name.trim();
    const meta: Parameters<typeof updateProjectMeta>[1] = { label: trimmed || project.label, icon, color };
    if (color !== (project.color ?? null)) meta.iconBackground = iconBackgroundForProjectColor(color);
    updateProjectMeta(project.id, meta);
    onClose();
  };

  const handleDiscoverIcon = () => {
    if (!project || isDiscovering) return;
    setIsDiscovering(true);
    void discoverProjectIcon(project.id)
      .then((result) => {
        if (!result.ok) {
          toast.error(result.error || t('projectEditDialog.toast.failedToDiscoverIcon'));
          return;
        }
        if (result.skipped) {
          toast.success(t('projectEditDialog.toast.customIconAlreadySet'));
          return;
        }
        toast.success(t('projectEditDialog.toast.iconDiscovered'));
      })
      .finally(() => setIsDiscovering(false));
  };

  const handleRemoveDiscoveredIcon = () => {
    if (!project) return;
    void removeProjectIcon(project.id).then((result) => {
      if (!result.ok) {
        toast.error(result.error || t('projectEditDialog.toast.failedToRemoveIcon'));
        return;
      }
      toast.success(t('projectEditDialog.toast.iconRemoved'));
    });
  };

  const currentColorVar = resolveProjectColor(color);
  const isCustomColor = color !== null && isHexColor(color) && !COLOR_PRESETS.some((preset) => preset === color.toLowerCase());
  const previewIconName = icon ? PROJECT_ICON_MAP[icon] : null;
  const hasImageIcon = Boolean(currentIconImage);

  return (
    <>
      <MobileFullscreenSurface
        open={open}
        onClose={onClose}
        title={t('projectEditDialog.title')}
        ariaLabel={t('projectEditDialog.title')}
        noHeaderBorder
        trailing={
          <Button
            type="button"
            variant="default"
            size="sm"
            aria-label={t('projectEditDialog.actions.save')}
            onClick={handleSave}
            disabled={!name.trim()}
            style={{ touchAction: 'manipulation' }}
          >
            <RiCheckLine className="size-4" />
            {t('projectEditDialog.actions.save')}
          </Button>
        }
      >
        {project ? (
          <ScrollableOverlay outerClassName="h-full" className="space-y-6 px-4 pb-8 pt-2" disableHorizontal>
            <div className="flex justify-center pt-2">
              <span
                className="flex size-16 items-center justify-center overflow-hidden oc-tile rounded-xl text-muted-foreground"
                style={hasImageIcon && project.iconBackground ? { backgroundColor: project.iconBackground } : undefined}
              >
                {hasImageIcon ? (
                  <ProjectIconImage
                    project={{ id: project.id, iconImage: currentIconImage }}
                    options={{
                      themeVariant: currentTheme.metadata.variant,
                      iconColor: currentTheme.colors.surface.foreground,
                    }}
                    className="size-full object-contain"
                    fallback={<RiFolder6Line className="size-7" />}
                  />
                ) : previewIconName ? (
                  <Icon name={previewIconName} className="size-7" style={currentColorVar ? { color: currentColorVar } : undefined} />
                ) : (
                  <RiFolder6Line className="size-7" style={currentColorVar ? { color: currentColorVar } : undefined} />
                )}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={nameFieldId} className="typography-ui-label font-medium text-foreground">
                {t('projectEditDialog.field.name')}
              </label>
              <Input
                id={nameFieldId}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('projectEditDialog.field.namePlaceholder')}
                className="h-11"
              />
              <p className="truncate typography-meta text-muted-foreground" title={project.path}>
                {project.path}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <label className="typography-ui-label font-medium text-foreground">
                {t('projectEditDialog.field.color')}
              </label>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => setColor(null)}
                  aria-label={t('projectEditDialog.option.none')}
                  aria-pressed={color === null}
                  className={cn(
                    'flex size-9 items-center justify-center rounded-md border-2 transition-colors',
                    color === null ? 'border-foreground' : 'border-edge hover:border-edge-strong',
                  )}
                  style={{ touchAction: 'manipulation' }}
                >
                  <span className="h-0.5 w-4 rotate-45 rounded-full bg-muted-foreground/40" />
                </button>
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setColor(preset)}
                    aria-label={t('settings.projects.appearance.colorSwatchAria', { color: preset })}
                    title={preset}
                    aria-pressed={color === preset}
                    className={cn(
                      'size-9 rounded-md border-2 transition-colors',
                      color === preset ? 'border-foreground' : 'border-transparent hover:border-edge',
                    )}
                    style={{ backgroundColor: preset, touchAction: 'manipulation' }}
                  />
                ))}
                <CustomColorPicker
                  value={color?.toLowerCase() ?? ''}
                  isCustom={isCustomColor}
                  onChange={(next) => setColor(next || null)}
                  labels={{ custom: t('settings.projects.appearance.colorCustomAria'), hex: t('settings.projects.appearance.colorHexAria') }}
                  buttonClassName={cn(
                    'flex size-9 touch-manipulation items-center justify-center rounded-md border-2 transition-colors',
                    isCustomColor ? 'border-foreground' : 'border-dashed border-edge text-muted-foreground hover:border-edge-strong',
                  )}
                  inputClassName="h-9 w-28 text-[16px]"
                  commitWhileTyping
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label className="typography-ui-label font-medium text-foreground">
                {t('projectEditDialog.field.icon')}
              </label>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => setIcon(null)}
                  aria-label={t('projectEditDialog.option.none')}
                  aria-pressed={icon === null}
                  className={cn(ICON_OPTION_CLASS, icon === null && ICON_OPTION_SELECTED_CLASS)}
                  style={{ touchAction: 'manipulation' }}
                >
                  <span className="h-0.5 w-4 rotate-45 rounded-full bg-muted-foreground/40" />
                </button>
                {PROJECT_ICONS.map((i) => (
                  <button
                    key={i.key}
                    type="button"
                    onClick={() => setIcon(i.key)}
                    aria-label={i.label}
                    aria-pressed={icon === i.key}
                    className={cn(ICON_OPTION_CLASS, icon === i.key && ICON_OPTION_SELECTED_CLASS)}
                    style={{ touchAction: 'manipulation' }}
                  >
                    <Icon name={i.Icon} className="size-4" style={currentColorVar ? { color: currentColorVar } : undefined} />
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={handleDiscoverIcon} disabled={isDiscovering} aria-busy={isDiscovering}>
                  <ButtonFeedback state={isDiscovering ? 'pending' : null}>{t('projectEditDialog.actions.discoverFavicon')}</ButtonFeedback>
                </Button>
                <span role="status" className="sr-only">{isDiscovering ? t('projectEditDialog.actions.discovering') : ''}</span>
                {hasImageIcon ? (
                  <Button size="sm" variant="outline" onClick={handleRemoveDiscoveredIcon}>
                    {t('projectEditDialog.actions.removeProjectIcon')}
                  </Button>
                ) : null}
              </div>
            </div>

            {isGitRepo ? (
              <div className="flex flex-col gap-2">
                <label className="typography-ui-label font-medium text-foreground">
                  {t('mobile.projectEdit.worktreesTitle')}
                </label>
                {worktrees.length === 0 ? (
                  <p className="typography-meta text-muted-foreground">
                    {t('mobile.projectEdit.worktreesEmpty')}
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {worktrees.map((worktree) => (
                      <WorktreeRow
                        key={worktree.path}
                        worktree={worktree}
                        onDelete={() => setWorktreeToDelete(worktree)}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {isGitRepo && isolatedSpacesEnabled ? <MobileProjectSpaces projectPath={project.path} /> : null}
          </ScrollableOverlay>
        ) : null}
      </MobileFullscreenSurface>

      {project ? (
        <MobileDeleteWorktreeDialog
          open={Boolean(worktreeToDelete)}
          project={{ id: project.id, path: project.path }}
          worktree={worktreeToDelete}
          onClose={() => setWorktreeToDelete(null)}
        />
      ) : null}
    </>
  );
};
