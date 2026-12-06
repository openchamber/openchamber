import { DirectoryActionIndicator } from '../sessions/DirectoryActionIndicator';
import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ROW_SORT_TRANSITION } from '../rowDrag';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { Icon } from '@/components/icon/Icon';
import { cn, getRevealLabelKey } from '@/lib/utils';
import type { FileManager } from '@/lib/api/files-api';
import { copyTextToClipboard } from '@/lib/clipboard';
import { toast } from '@/components/ui';
import { PROJECT_ICON_MAP, resolveProjectColor, ProjectIconImage } from '@/lib/projectMeta';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { useI18n } from '@/lib/i18n';
import { CrossfadeZoneHeader } from './CrossfadeZoneHeaders';
import { useProjectFolderMissing } from './useProjectFolderMissing';
import { MachineStatusMark } from '../works/MachineStatus';
import { openMachineWorkDialog } from '@/components/machine-work/machineWorkDialogState';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { traitsOf } from '@/lib/locations/traits';

type ProjectIdentityProps = {
  id: string;
  projectLabel: string;
  projectIcon?: string;
  projectColor?: string;
  projectIconImage?: { mime: string; updatedAt: number; source: 'custom' | 'auto' };
  projectIconBackground?: string;
};

type ProjectHeaderIdentityProps = ProjectIdentityProps & {
  isCollapsed?: boolean;
  alwaysShowActions?: boolean;
  keepIconWithCollapse?: boolean;
  labelClassName?: string;
};

type ProjectPickerOption = ProjectIdentityProps & { projectDescription: string };

const ProjectHeaderIdentity: React.FC<ProjectHeaderIdentityProps> = ({
  id,
  projectLabel,
  projectIcon,
  projectColor,
  projectIconImage,
  projectIconBackground,
  isCollapsed,
  alwaysShowActions = false,
  keepIconWithCollapse = false,
  labelClassName,
}) => {
  const { currentTheme } = useThemeSystem();
  const projectIconName = projectIcon ? PROJECT_ICON_MAP[projectIcon] : null;
  const iconColor = resolveProjectColor(projectColor);
  const hasCollapseControl = isCollapsed !== undefined;
  const chevronInSlot = hasCollapseControl && !keepIconWithCollapse;
  const iconVisibilityClassName = chevronInSlot
    ? (alwaysShowActions ? 'hidden' : 'group-hover/project:opacity-0 group-has-[:focus-visible]/project:opacity-0')
    : undefined;

  return (
    <>
      <span className="relative inline-flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center">
        {chevronInSlot ? (
          <span className={cn(
            'h-3.5 w-3.5 items-center justify-center text-muted-foreground',
            alwaysShowActions ? 'inline-flex' : 'absolute inset-0 inline-flex opacity-0 group-hover/project:opacity-100 group-has-[:focus-visible]/project:opacity-100',
          )}>
            <Icon name={isCollapsed ? 'arrow-right-s' : 'arrow-down-s'} className="h-3.5 w-3.5" />
          </span>
        ) : null}
        {projectIconImage ? (
          <span
            className={cn(
              'h-3.5 w-3.5 items-center justify-center overflow-hidden rounded-[3px]',
              chevronInSlot && alwaysShowActions ? 'hidden' : 'inline-flex',
              iconVisibilityClassName,
            )}
            style={projectIconBackground ? { backgroundColor: projectIconBackground } : undefined}
          >
            <ProjectIconImage
              project={{ id, iconImage: projectIconImage }}
              options={{
                themeVariant: currentTheme.metadata.variant,
                iconColor: currentTheme.colors.surface.foreground,
              }}
              className="h-full w-full object-contain"
              fallback={projectIconName ? (
                <Icon name={projectIconName} className="h-3.5 w-3.5" style={iconColor ? { color: iconColor } : undefined} />
              ) : (
                <Icon name="folder" className="h-3.5 w-3.5 text-muted-foreground" style={iconColor ? { color: iconColor } : undefined} />
              )}
            />
          </span>
        ) : projectIconName ? (
          <Icon name={projectIconName} className={cn('h-3.5 w-3.5', iconVisibilityClassName)} style={iconColor ? { color: iconColor } : undefined} />
        ) : (
          <Icon name="folder" className={cn('h-3.5 w-3.5 text-muted-foreground', iconVisibilityClassName)} style={iconColor ? { color: iconColor } : undefined} />
        )}
      </span>
      <span className={cn('truncate font-medium text-foreground typography-ui-label', labelClassName)}>{projectLabel}</span>
      {hasCollapseControl && keepIconWithCollapse ? (
        <Icon
          name={isCollapsed ? 'arrow-right-s' : 'arrow-down-s'}
          className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground"
        />
      ) : null}
    </>
  );
};

interface SortableProjectItemProps extends ProjectIdentityProps {
  disabled?: boolean;
  sortGroup?: string;
  projectDescription: string;
  projectDirectory?: string;
  isCollapsed: boolean;
  isRepo: boolean;
  hideDirectoryControls: boolean;
  mobileVariant: boolean;
  alwaysShowActions: boolean;
  onToggle: () => void;
  onNewSession: () => void;
  onNewLead?: () => void;
  onNewWorktreeSession?: () => void;
  onManageWorktrees?: () => void;
  onManageSpaces?: () => void;
  onOpenSourceBoard?: () => void;
  onNewFolder?: () => void;
  onOpenFolder?: () => void;
  fileManager?: FileManager;
  onRenameStart?: () => void;
  onArchiveAll?: () => void;
  onClose?: () => void;
  machine?: { nodeId: string; name: string } | null;
  children?: React.ReactNode;
  showCreateButtons?: boolean;
  hideHeader?: boolean;
  statusIndicator?: React.ReactNode;
  openSidebarMenuKey: string | null;
  setOpenSidebarMenuKey: (key: string | null) => void;
  projectPickerOptions?: ProjectPickerOption[];
  onProjectSelect?: (projectId: string) => void;
}

const NewSessionMenu: React.FC<{ onNewSession: () => void; onNewLead: (() => void) | undefined; children: React.ReactNode }> = ({ onNewSession, onNewLead, children }) => {
  const { t } = useI18n();
  const position = 'absolute inset-e-0.5 top-1/2 z-10 -translate-y-1/2';
  if (!onNewLead) return <div className={position}>{children}</div>;
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div className={position} />}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-[160px]">
        <ContextMenuItem onClick={onNewSession}>
          <Icon name="add" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.newSession')}
        </ContextMenuItem>
        <ContextMenuItem onClick={onNewLead}>
          <Icon name="lead" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.newLead')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};

export const SortableProjectItem: React.FC<SortableProjectItemProps> = ({
  id,
  disabled = false,
  sortGroup = 'projects',
  projectLabel,
  projectDescription,
  projectDirectory,
  projectIcon,
  projectColor,
  projectIconImage,
  projectIconBackground,
  isCollapsed,
  isRepo,
  hideDirectoryControls,
  mobileVariant,
  alwaysShowActions,
  onToggle,
  onNewSession,
  onNewLead,
  onNewWorktreeSession,
  onManageWorktrees,
  onManageSpaces,
  onOpenSourceBoard,
  onNewFolder,
  onOpenFolder,
  fileManager,
  onRenameStart,
  onArchiveAll,
  onClose,
  machine = null,
  children,
  showCreateButtons = true,
  hideHeader = false,
  statusIndicator = null,
  openSidebarMenuKey,
  setOpenSidebarMenuKey,
  projectPickerOptions,
  onProjectSelect,
}) => {
  const { t } = useI18n();
  const folderMissing = useProjectFolderMissing(projectDirectory);
  const stickyZoneHeaders = true;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    node,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled, data: { type: 'project', sortGroup, rowKey: `project:${id}:header`, element: () => node.current }, transition: ROW_SORT_TRANSITION });

  const menuInstanceKey = `project:${id}`;
  const isMenuOpen = openSidebarMenuKey === menuInstanceKey;
  const [isContextMenuOpen, setIsContextMenuOpen] = React.useState(false);
  const isProjectPicker = Boolean(projectPickerOptions && onProjectSelect);

  const handleMenuOpenChange = React.useCallback((open: boolean) => {
    if (open) setIsContextMenuOpen(false);
    setOpenSidebarMenuKey(open ? menuInstanceKey : null);
  }, [menuInstanceKey, setOpenSidebarMenuKey]);

  const handleCopyPath = React.useCallback(() => {
    if (!projectDirectory) return;
    void copyTextToClipboard(projectDirectory)
      .then((result) => {
        if (result.ok) {
          toast.success(t('sessions.sidebar.project.copyPath.success'));
          return;
        }
        toast.error(t('sessions.sidebar.project.copyPath.error'));
      })
      .catch(() => toast.error(t('sessions.sidebar.project.copyPath.error')));
  }, [projectDirectory, t]);

  const hasMachines = useNodesStore((state) => state.nodes.size > 0);
  const canSendToMachine = hasMachines && !hideDirectoryControls && !machine && Boolean(projectDirectory) && !traitsOf(projectDirectory).ownServer;
  const renderProjectMenuItems = (Item: React.ElementType) => (
    <>
      {showCreateButtons && !isRepo && !hideDirectoryControls && onNewSession && (
        <Item onClick={onNewSession}>
          <Icon name="add" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.newSession')}
        </Item>
      )}
      {showCreateButtons && !hideDirectoryControls && onNewLead && (
        <Item onClick={onNewLead}>
          <Icon name="lead" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.newLead')}
        </Item>
      )}
      {isRepo && !hideDirectoryControls && onManageWorktrees && (
        <Item onClick={onManageWorktrees}>
          <Icon name="git-branch" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.manageWorktrees')}
        </Item>
      )}
      {isRepo && !hideDirectoryControls && onManageSpaces && (
        <Item onClick={onManageSpaces}>
          <Icon name="instance" className="me-1.5 h-4 w-4" />
          {t('spaces.page.menuItem')}
        </Item>
      )}
      {isRepo && !hideDirectoryControls && onOpenSourceBoard && (
        <Item onClick={onOpenSourceBoard}>
          <Icon name="git-pull-request" className="me-1.5 h-4 w-4" />
          {t('sourceBoard.title')}
        </Item>
      )}
      {canSendToMachine && projectDirectory && (
        <Item onClick={() => openMachineWorkDialog({ kind: 'send-project', directory: projectDirectory, label: projectLabel })}>
          <Icon name="send-plane" className="me-1.5 h-4 w-4" />
          {t('machineWork.send.menu')}
        </Item>
      )}
      {!hideDirectoryControls && onNewFolder && (
        <Item onClick={onNewFolder}>
          <Icon name="folder-add" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.folders.newFolderEllipsis')}
        </Item>
      )}
      {onOpenFolder && (
        <Item onClick={onOpenFolder}>
          <Icon name="folder-received" className="me-1.5 h-4 w-4" />
          {t(fileManager === 'finder' ? 'common.revealPath.finder'
            : fileManager === 'explorer' ? 'sessions.sidebar.project.actions.showInExplorer'
            : fileManager === 'other' ? 'sessions.sidebar.project.actions.showInFileManager'
            : getRevealLabelKey())}
        </Item>
      )}
      {projectDirectory && (
        <Item onClick={handleCopyPath}>
          <Icon name="link" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.copyPath')}
        </Item>
      )}
      {onRenameStart ? (
        <Item onClick={onRenameStart}>
          <Icon name="pencil-ai" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.edit')}
        </Item>
      ) : null}
      {onArchiveAll && (
        <Item onClick={onArchiveAll}>
          <Icon name="archive" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.archiveAll')}
        </Item>
      )}
      {onClose ? (
        <Item onClick={onClose} className="text-destructive focus:text-destructive">
          <Icon name="close" className="me-1.5 h-4 w-4" />
          {t('sessions.sidebar.project.actions.closeProject')}
        </Item>
      ) : null}
    </>
  );

  const handleMenuTriggerClick = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  }, []);

  const handleMenuTriggerPointerDown = React.useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  }, []);

  const handleMenuTriggerMouseDown = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  }, []);

  const handleToggleClick = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    if (event.ctrlKey) return;
    onToggle();
  }, [onToggle]);

  const showWorktreeAction = showCreateButtons && isRepo && !hideDirectoryControls && Boolean(onNewWorktreeSession);
  const showMenuButton = !hideDirectoryControls && alwaysShowActions;
  const groupedHeaderActionCount = (showWorktreeAction ? 1 : 0) + (showMenuButton ? 1 : 0);
  const headerActionsReserveClass = groupedHeaderActionCount === 2
    ? '[--oc-actions-reserve:4.125rem]'
    : groupedHeaderActionCount === 1 && showCreateButtons
      ? '[--oc-actions-reserve:2.375rem]'
      : showCreateButtons || groupedHeaderActionCount === 1
        ? '[--oc-actions-reserve:0.75rem]'
        : undefined;
  const headerLabelMaskClass = alwaysShowActions || !headerActionsReserveClass
    ? undefined
    : isMenuOpen
      ? 'oc-actions-mask'
      : 'group-hover/project:oc-actions-mask group-has-[:focus-visible]/project:oc-actions-mask';
  const headerCoveredFadeClass = alwaysShowActions || !headerActionsReserveClass
    ? undefined
    : isMenuOpen
      ? 'opacity-0'
      : 'group-hover/project:opacity-0 group-has-[:focus-visible]/project:opacity-0';

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('relative', isDragging && 'opacity-0')}
    >
      {!hideHeader ? (
        <>
          <ContextMenu open={isContextMenuOpen} onOpenChange={setIsContextMenuOpen}>
            <ContextMenuTrigger
              render={
                <CrossfadeZoneHeader
                  className={cn(
                    '-ms-2.5 -me-2 text-start group/project select-none',
                    stickyZoneHeaders && 'sticky top-0 z-20',
                    stickyZoneHeaders && (mobileVariant ? 'bg-background' : 'bg-sidebar'),
                  )}
                  data-sidebar-sticky-header={stickyZoneHeaders ? 'true' : undefined}
                  onContextMenu={(event) => {
                    if (hideDirectoryControls) return;
                    event.preventDefault();
                    setIsContextMenuOpen(true);
                  }}
                />
              }
            >
            <div
              ref={setActivatorNodeRef}
              className={cn('relative flex items-center gap-1 py-1 ps-4 pe-3.5', !disabled && 'cursor-grab active:cursor-grabbing')}
              {...attributes}
              {...listeners}
            >
              {isProjectPicker ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className={cn(
                        '@container flex min-w-0 flex-1 items-center gap-1.5 rounded-md text-start focus-visible:outline-none',
                        alwaysShowActions
                          ? (isRepo && !hideDirectoryControls ? 'pe-20' : 'pe-14')
                          : headerActionsReserveClass,
                      )}
                      aria-label={t('sessions.sidebar.project.selectAria', { project: projectLabel })}
                    >
                      <ProjectHeaderIdentity id={id} projectLabel={projectLabel} projectIcon={projectIcon} projectColor={projectColor} projectIconImage={projectIconImage} projectIconBackground={projectIconBackground} labelClassName={cn('[--oc-actions-inset:1.25rem]', headerLabelMaskClass)} />
                      <Icon name="arrow-down-s" className={cn('h-3.5 w-3.5 flex-shrink-0 text-muted-foreground', headerCoveredFadeClass)} />
                      {projectDirectory ? <DirectoryActionIndicator directory={projectDirectory} className={cn('ms-auto', headerCoveredFadeClass)} /> : null}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-h-[min(360px,var(--available-height))] w-64 max-w-[calc(100vw-16px)] overflow-y-auto">
                    {projectPickerOptions?.map((option) => (
                      <DropdownMenuItem key={option.id} onClick={() => onProjectSelect?.(option.id)} className="flex items-center justify-between gap-3" title={option.projectDescription}>
                        <span className="flex min-w-0 items-center gap-1.5">
                          <ProjectHeaderIdentity {...option} />
                        </span>
                        {option.id === id ? <Icon name="check" className="h-4 w-4 flex-shrink-0 text-interactive-selection-foreground" /> : null}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : <Tooltip>
                <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={handleToggleClick}
                      data-row-drag=""
                      className={cn(
                        '@container flex-1 min-w-0 flex items-center gap-1.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md',
                        alwaysShowActions
                          ? (isRepo && !hideDirectoryControls ? 'pe-20' : 'pe-14')
                          : headerActionsReserveClass,
                      )}
                    >
                    <ProjectHeaderIdentity
                      id={id}
                      projectLabel={projectLabel}
                      projectIcon={projectIcon}
                      projectColor={projectColor}
                      projectIconImage={projectIconImage}
                      projectIconBackground={projectIconBackground}
                      isCollapsed={isCollapsed}
                      alwaysShowActions={alwaysShowActions}
                      keepIconWithCollapse={mobileVariant}
                      labelClassName={cn('[--oc-actions-inset:1.25rem]', headerLabelMaskClass)}
                    />
                    {machine ? (
                      <span className={cn('inline-flex min-w-0 flex-shrink items-center gap-1 typography-micro text-muted-foreground', headerCoveredFadeClass)}>
                        <Icon name="computer" className="h-3 w-3 flex-shrink-0" aria-hidden={false} role="img" aria-label={t('sessions.sidebar.group.machine')} />
                        <span dir="auto" className="min-w-0 truncate">{machine.name || t('sessions.sidebar.grouping.machineUnnamed')}</span>
                        <MachineStatusMark nodeId={machine.nodeId} />
                      </span>
                    ) : null}
                    {folderMissing ? (
                      <span
                        className={cn('inline-flex flex-shrink-0 items-center text-status-warning', headerCoveredFadeClass)}
                        title={t('sessions.sidebar.project.folderMissing')}
                        aria-label={t('sessions.sidebar.project.folderMissing')}
                      >
                        <Icon name="alert" className="h-3 w-3" />
                      </span>
                    ) : null}
                    {statusIndicator ? (
                      <span className={cn('ms-1 inline-flex flex-shrink-0 items-center', headerCoveredFadeClass)}>{statusIndicator}</span>
                    ) : null}
                    {projectDirectory ? <DirectoryActionIndicator directory={projectDirectory} className={cn('ms-auto', headerCoveredFadeClass)} /> : null}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={8}>
                  {projectDescription}
                </TooltipContent>
              </Tooltip>}

              <div className={cn(
                'absolute top-1/2 z-10 flex -translate-y-1/2 items-center gap-1',
                showCreateButtons ? 'inset-e-7' : 'inset-e-0.5',
              )}>
                {showCreateButtons && isRepo && !hideDirectoryControls && onNewWorktreeSession ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNewWorktreeSession();
                        }}
                        className={cn(
                        'inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:text-foreground',
                          alwaysShowActions ? 'opacity-100' : 'opacity-0 pointer-events-none group-hover/project:opacity-100 group-hover/project:pointer-events-auto group-has-[:focus-visible]/project:opacity-100 group-has-[:focus-visible]/project:pointer-events-auto',
                        )}
                        aria-label={t('sessions.sidebar.project.actions.newWorktree')}
                      >
                        <Icon name="worktree" className="h-3.5 w-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" sideOffset={4}>
                      <p>{t('sessions.sidebar.project.actions.newWorktreeEllipsis')}</p>
                    </TooltipContent>
                  </Tooltip>
                ) : null}

                {!hideDirectoryControls ? (
                <DropdownMenu
                  open={isMenuOpen}
                  onOpenChange={handleMenuOpenChange}
                >
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          'inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:text-foreground',
                          !showMenuButton && 'pointer-fine:hidden',
                          isMenuOpen
                            ? 'opacity-100 pointer-events-auto'
                            : alwaysShowActions
                              ? 'opacity-100'
                              : 'opacity-0 pointer-events-none group-hover/project:opacity-100 group-hover/project:pointer-events-auto group-has-[:focus-visible]/project:opacity-100 group-has-[:focus-visible]/project:pointer-events-auto',
                        )}
                        aria-label={t('sessions.sidebar.project.actions.projectMenu')}
                        onPointerDown={handleMenuTriggerPointerDown}
                        onMouseDown={handleMenuTriggerMouseDown}
                        onClick={handleMenuTriggerClick}
                      >
                        <Icon name="more-2" className="h-3 w-3" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-[180px]">
                      {renderProjectMenuItems(DropdownMenuItem)}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>

              {showCreateButtons && onNewSession ? (
                <NewSessionMenu onNewSession={onNewSession} onNewLead={hideDirectoryControls ? undefined : onNewLead}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNewSession();
                        }}
                        className={cn(
                          'inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          alwaysShowActions ? 'opacity-100' : 'opacity-0 pointer-events-none group-hover/project:opacity-100 group-hover/project:pointer-events-auto group-has-[:focus-visible]/project:opacity-100 group-has-[:focus-visible]/project:pointer-events-auto',
                        )}
                        aria-label={isRepo
                          ? t('sessions.sidebar.project.actions.newDraftSession')
                          : t('sessions.sidebar.project.actions.newSession')}
                      >
                        <Icon name="add" className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" sideOffset={4}>
                      <p>{isRepo
                        ? t('sessions.sidebar.project.actions.newDraftSession')
                        : t('sessions.sidebar.project.actions.newSession')}</p>
                    </TooltipContent>
                  </Tooltip>
                </NewSessionMenu>
              ) : null}
            </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="min-w-[180px]">
              {renderProjectMenuItems(ContextMenuItem)}
            </ContextMenuContent>
          </ContextMenu>
        </>
      ) : null}

      {children}
    </div>
  );
};

