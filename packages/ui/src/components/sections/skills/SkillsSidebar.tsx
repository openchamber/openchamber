import React, { useMemo } from 'react';
import { SettingsProjectSelector } from '@/components/sections/shared/SettingsProjectSelector';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui';
import { isMobileDeviceViaCSS } from '@/lib/device';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { invalidateSkillsLoadCache, selectSkillPoliciesForDirectory, selectSkillsForDirectory, useSkillsStore, type DiscoveredSkill } from '@/stores/useSkillsStore';
import { getSkillSwitchState } from '@/stores/skillSwitch';
import { mcpSkillServer, skillDeletionTarget } from './skillLocations';
import { McpSkillsCheckbox } from './McpSkillsCheckbox';
import { useSettingsDirectory } from '@/hooks/useSettingsDirectory';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { SettingsSidebarNoMatches, SettingsSidebarSearch } from '@/components/sections/shared/SettingsSidebarSearch';
import { matchesRankQuery } from '@/lib/search/fuzzySearch';
import { SidebarGroup } from '@/components/sections/shared/SidebarGroup';
import { Icon } from "@/components/icon/Icon";
import { useI18n } from '@/lib/i18n';
import { SETTINGS_SECTION_TITLE_CLASS, SettingsAnchorGate } from '@/components/sections/shared/SettingsSection';

interface SkillsSidebarProps {
  onItemSelect?: () => void;
}

const BUILT_IN_SKILL_LOCATION = '<built-in>';

const isBuiltInSkill = (skill: DiscoveredSkill | null | undefined): boolean => skill?.path === BUILT_IN_SKILL_LOCATION;
const isRenamableSkill = (skill: DiscoveredSkill | null | undefined): boolean => (
  !!skill && !isBuiltInSkill(skill) && skill.renamable === true
);

export const SkillsSidebar: React.FC<SkillsSidebarProps> = ({ onItemSelect }) => {
  const { t } = useI18n();
  const [query, setQuery] = React.useState('');
  const [renameDialogSkill, setRenameDialogSkill] = React.useState<DiscoveredSkill | null>(null);
  const [renameNewName, setRenameNewName] = React.useState('');
  const [deleteDialogSkill, setDeleteDialogSkill] = React.useState<DiscoveredSkill | null>(null);
  const [isDeletePending, setIsDeletePending] = React.useState(false);
  const [openMenuSkill, setOpenMenuSkill] = React.useState<string | null>(null);

  const {
    selectedSkillName,
    setSelectedSkill,
    setSkillDraft,
    deleteSkill,
    renameSkill,
    getSkillDetail,
  } = useSkillsStore(useShallow((s) => ({
    selectedSkillName: s.selectedSkillName,
    setSelectedSkill: s.setSelectedSkill,
    setSkillDraft: s.setSkillDraft,
    deleteSkill: s.deleteSkill,
    renameSkill: s.renameSkill,
    getSkillDetail: s.getSkillDetail,
  })));

  const settingsDirectory = useSettingsDirectory();
  const skills = useSkillsStore((state) => selectSkillsForDirectory(state, settingsDirectory));
  const policies = useSkillsStore((state) => selectSkillPoliciesForDirectory(state, settingsDirectory));
  const offReason = (skill: DiscoveredSkill): SkillOffReason => {
    if (!policies) return null;
    const state = getSkillSwitchState(policies, skill.id);
    if (state.enabled) return null;
    return state.switchable ? 'switch' : 'policy';
  };
  const loadSkills = useSkillsStore((state) => state.loadSkills);

  React.useEffect(() => {
    void loadSkills(settingsDirectory);
  }, [loadSkills, settingsDirectory]);

  const bgClass = 'bg-background';

  const handleCreateNew = () => {
    const baseName = 'new-skill';
    let newName = baseName;
    let counter = 1;
    while (skills.some((s) => s.name === newName)) {
      newName = `${baseName}-${counter}`;
      counter++;
    }

    setSkillDraft({ name: newName, scope: 'user', source: 'opencode', description: '' });
    setSelectedSkill(newName);
    onItemSelect?.();

  };

  const handleDeleteSkill = async (skill: DiscoveredSkill) => {
    if (isBuiltInSkill(skill)) return;
    setDeleteDialogSkill(skill);
  };

  const handleConfirmDeleteSkill = async () => {
    if (!deleteDialogSkill) {
      return;
    }
    if (isBuiltInSkill(deleteDialogSkill) || !skills.some(skill => skill.path === deleteDialogSkill.path
      && skill.name === deleteDialogSkill.name && skill.scope === deleteDialogSkill.scope && skill.source === deleteDialogSkill.source)) {
      setDeleteDialogSkill(null);
      return;
    }

    setIsDeletePending(true);
    const target = skillDeletionTarget(deleteDialogSkill, settingsDirectory);
    const success = target && await deleteSkill(target.name, target.directory, target.location);
    if (success) {
      toast.success(t('settings.skills.sidebar.toast.skillDeleted', { name: deleteDialogSkill.name }));
      setDeleteDialogSkill(null);
    } else {
      toast.error(t('settings.skills.sidebar.toast.deleteSkillFailed'));
    }
    setIsDeletePending(false);
  };

  const handleDuplicateSkill = async (skill: DiscoveredSkill) => {
    if (isBuiltInSkill(skill)) return;

    const baseName = skill.name;
    let copyNumber = 1;
    let newName = `${baseName}-copy`;

    while (skills.some((s) => s.name === newName)) {
      copyNumber++;
      newName = `${baseName}-copy-${copyNumber}`;
    }

    const detail = await getSkillDetail(skill.name, settingsDirectory);
    if (!detail) {
      toast.error(t('settings.skills.sidebar.toast.duplicateLoadFailed'));
      return;
    }

      setSkillDraft({
        name: newName,
        scope: skill.scope || 'user',
        source: skill.source || 'opencode',
        description: detail.sources.md.fields.includes('description') ? '' : '',
        instructions: '',
      });
    setSelectedSkill(newName);

  };

  const handleOpenRenameDialog = (skill: DiscoveredSkill) => {
    if (!isRenamableSkill(skill)) return;
    setRenameNewName(skill.name);
    setRenameDialogSkill(skill);
  };

  const handleRenameSkill = async () => {
    if (!renameDialogSkill) return;
    if (!isRenamableSkill(renameDialogSkill)) {
      setRenameDialogSkill(null);
      return;
    }

    const sanitizedName = renameNewName.trim().replace(/\s+/g, '-').toLowerCase();

    if (!sanitizedName) {
      toast.error(t('settings.skills.page.toast.skillNameRequired'));
      return;
    }

    if (sanitizedName === renameDialogSkill.name) {
      setRenameDialogSkill(null);
      return;
    }

    if (skills.some((s) => s.name === sanitizedName)) {
      toast.error(t('settings.skills.page.toast.skillExists'));
      return;
    }

    const success = await renameSkill(renameDialogSkill.name, sanitizedName, settingsDirectory);
    if (success) {
      toast.success(t('settings.skills.sidebar.toast.skillRenamed', { name: sanitizedName }));
      setSelectedSkill(sanitizedName);
    } else {
      toast.error(t('settings.skills.sidebar.toast.renameFailed'));
    }

    setRenameDialogSkill(null);
  };

  const shownSkills = skills.filter((skill) => matchesRankQuery([skill.name, skill.description], query));
  const projectSkills = shownSkills.filter((s) => s.scope === 'project');
  const userSkills = shownSkills.filter((s) => s.scope === 'user');

  function groupSkillsByFolder(list: DiscoveredSkill[]) {
    const groups: Record<string, DiscoveredSkill[]> = Object.create(null);
    const ungrouped: DiscoveredSkill[] = [];
    for (const skill of list) {
      const group = mcpSkillServer(skill) ?? skill.group;
      if (group) {
        if (!groups[group]) groups[group] = [];
        groups[group].push(skill);
      } else {
        ungrouped.push(skill);
      }
    }
    const sortedGroups = Object.keys(groups)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({
        name,
        skills: [...groups[name]].sort((a, b) => a.name.localeCompare(b.name)),
      }));
    ungrouped.sort((a, b) => a.name.localeCompare(b.name));
    return { sortedGroups, ungrouped };
  }

  const groupedProjectSkills = useMemo(() => groupSkillsByFolder(projectSkills), [projectSkills]);
  const groupedUserSkills = useMemo(() => groupSkillsByFolder(userSkills), [userSkills]);

  return (
    <div className={cn('flex h-full flex-col', bgClass)}>
      <div className="border-b px-3 pt-4 pb-3">
        <h2 className={`${SETTINGS_SECTION_TITLE_CLASS} mb-3`}>{t('settings.skills.sidebar.title')}</h2>
        <SettingsProjectSelector className="mb-3" />
        <div className="flex items-center justify-between gap-2">
          <span className="typography-meta text-muted-foreground">{t('settings.skills.sidebar.total', { count: skills.length })}</span>
          <Button size="sm"
            data-settings-item="skills.create"
            variant="ghost"
            className="h-7 w-7 px-0 -my-1 text-muted-foreground"
            onClick={handleCreateNew}
          >
            <Icon name="add" className="h-3.5 w-3.5" />
          </Button>
        </div>
        {skills.length > 0 ? <SettingsSidebarSearch value={query} onChange={setQuery} /> : null}
        <SettingsAnchorGate id="skills.mcp">
          <McpSkillsCheckbox onChanged={() => { invalidateSkillsLoadCache(settingsDirectory); void loadSkills(settingsDirectory); }} />
        </SettingsAnchorGate>
      </div>

      <ScrollableOverlay outerClassName="flex-1 min-h-0" className="space-y-1 px-3 py-2 overflow-x-hidden">
        {skills.length === 0 ? (
          <div className="py-12 px-4 text-center text-muted-foreground">
            <Icon name="book-open" className="mx-auto mb-3 h-10 w-10 opacity-50" />
            <p className="typography-ui-label font-medium">{t('settings.skills.sidebar.empty.title')}</p>
            <p className="typography-meta mt-1 opacity-75">{t('settings.skills.sidebar.empty.description')}</p>
          </div>
        ) : shownSkills.length === 0 ? (
          <SettingsSidebarNoMatches query={query} />
        ) : (
          <>
            {projectSkills.length > 0 && (
              <>
                <div className="px-2 pb-1.5 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t('settings.skills.sidebar.section.project')}
                </div>
                {groupedProjectSkills.sortedGroups.map(({ name: groupName, skills: groupSkills }) => (
                  <SidebarGroup
                    key={groupName}
                    label={groupName}
                    count={groupSkills.length}
                    storageKey="project-skills"
                  >
                    {groupSkills.map((skill) => (
                      <SkillListItem
                        key={skill.name}
                        skill={skill}
                        off={offReason(skill)}
                        isSelected={selectedSkillName === skill.name}
                        onSelect={() => {
                          setSelectedSkill(skill.name);
                          onItemSelect?.();

                        }}
                        onRename={() => handleOpenRenameDialog(skill)}
                        onDelete={() => handleDeleteSkill(skill)}
                        onDuplicate={() => handleDuplicateSkill(skill)}
                        isMenuOpen={openMenuSkill === skill.name}
                        onMenuOpenChange={(open) => setOpenMenuSkill(open ? skill.name : null)}
                      />
                    ))}
                  </SidebarGroup>
                ))}
                {groupedProjectSkills.ungrouped.map((skill) => (
                  <SkillListItem
                    key={skill.name}
                    skill={skill}
                    off={offReason(skill)}
                    isSelected={selectedSkillName === skill.name}
                    onSelect={() => {
                      setSelectedSkill(skill.name);
                      onItemSelect?.();

                    }}
                    onRename={() => handleOpenRenameDialog(skill)}
                    onDelete={() => handleDeleteSkill(skill)}
                    onDuplicate={() => handleDuplicateSkill(skill)}
                    isMenuOpen={openMenuSkill === skill.name}
                    onMenuOpenChange={(open) => setOpenMenuSkill(open ? skill.name : null)}
                  />
                ))}
              </>
            )}

            {userSkills.length > 0 && (
              <>
                <div className="px-2 pb-1.5 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t('settings.skills.sidebar.section.user')}
                </div>
                {groupedUserSkills.sortedGroups.map(({ name: groupName, skills: groupSkills }) => (
                  <SidebarGroup
                    key={groupName}
                    label={groupName}
                    count={groupSkills.length}
                    storageKey="user-skills"
                  >
                    {groupSkills.map((skill) => (
                      <SkillListItem
                        key={skill.name}
                        skill={skill}
                        off={offReason(skill)}
                        isSelected={selectedSkillName === skill.name}
                        onSelect={() => {
                          setSelectedSkill(skill.name);
                          onItemSelect?.();

                        }}
                        onRename={() => handleOpenRenameDialog(skill)}
                        onDelete={() => handleDeleteSkill(skill)}
                        onDuplicate={() => handleDuplicateSkill(skill)}
                        isMenuOpen={openMenuSkill === skill.name}
                        onMenuOpenChange={(open) => setOpenMenuSkill(open ? skill.name : null)}
                      />
                    ))}
                  </SidebarGroup>
                ))}
                {groupedUserSkills.ungrouped.map((skill) => (
                  <SkillListItem
                    key={skill.name}
                    skill={skill}
                    off={offReason(skill)}
                    isSelected={selectedSkillName === skill.name}
                    onSelect={() => {
                      setSelectedSkill(skill.name);
                      onItemSelect?.();

                    }}
                    onRename={() => handleOpenRenameDialog(skill)}
                    onDelete={() => handleDeleteSkill(skill)}
                    onDuplicate={() => handleDuplicateSkill(skill)}
                    isMenuOpen={openMenuSkill === skill.name}
                    onMenuOpenChange={(open) => setOpenMenuSkill(open ? skill.name : null)}
                  />
                ))}
              </>
            )}
          </>
        )}
      </ScrollableOverlay>

      <Dialog
        open={deleteDialogSkill !== null}
        onOpenChange={(open) => {
          if (!open && !isDeletePending) {
            setDeleteDialogSkill(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('settings.skills.sidebar.deleteDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('settings.skills.sidebar.deleteDialog.description', { name: deleteDialogSkill?.name ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              size="sm"
              className="text-foreground hover:bg-interactive-hover hover:text-foreground"
              variant="ghost"
              onClick={() => setDeleteDialogSkill(null)}
              disabled={isDeletePending}
            >
              {t('settings.common.actions.cancel')}
            </Button>
            <Button size="sm" onClick={handleConfirmDeleteSkill} disabled={isDeletePending}>
              {t('settings.common.actions.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={renameDialogSkill !== null} onOpenChange={(open) => !open && setRenameDialogSkill(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('settings.skills.sidebar.renameDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('settings.skills.sidebar.renameDialog.description', { name: renameDialogSkill?.name ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <Input
            value={renameNewName}
            onChange={(e) => setRenameNewName(e.target.value)}
            placeholder={t('settings.skills.sidebar.renameDialog.placeholder')}
            className="text-foreground placeholder:text-muted-foreground"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleRenameSkill();
              }
            }}
          />
          <DialogFooter>
            <Button
              size="sm"
              className="text-foreground hover:bg-interactive-hover hover:text-foreground"
              variant="ghost"
              onClick={() => setRenameDialogSkill(null)}
            >
              {t('settings.common.actions.cancel')}
            </Button>
            <Button size="sm" onClick={handleRenameSkill}>
              {t('settings.common.actions.rename')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

type SkillOffReason = 'switch' | 'policy' | null;

interface SkillListItemProps {
  skill: DiscoveredSkill;
  off: SkillOffReason;
  isSelected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  isMenuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
}

const SkillListItem: React.FC<SkillListItemProps> = ({
  skill,
  off,
  isSelected,
  onSelect,
  onDelete,
  onRename,
  onDuplicate,
  isMenuOpen,
  onMenuOpenChange,
}) => {
  const { t } = useI18n();
  const isMobile = isMobileDeviceViaCSS();
  const isBuiltIn = isBuiltInSkill(skill);
  const canRename = isRenamableSkill(skill);
  const [isContextMenuOpen, setIsContextMenuOpen] = React.useState(false);
  const renderMenuItems = (Item: React.ElementType) => (
    <>
      {canRename ? (
        <Item onClick={(e: React.MouseEvent) => { e.stopPropagation(); onRename(); }}>
          <Icon name="edit" className="h-4 w-4 me-px" />
          {t('settings.common.actions.rename')}
        </Item>
      ) : null}
      <Item onClick={(e: React.MouseEvent) => { e.stopPropagation(); onDuplicate(); }}>
        <Icon name="file-copy" className="h-4 w-4 me-px" />
        {t('settings.common.actions.duplicate')}
      </Item>
      <Item onClick={(e: React.MouseEvent) => { e.stopPropagation(); onDelete(); }} className="text-destructive focus:text-destructive">
        <Icon name="delete-bin" className="h-4 w-4 me-px" />
        {t('settings.common.actions.delete')}
      </Item>
    </>
  );
  return (
    <ContextMenu open={!isBuiltIn && isContextMenuOpen} onOpenChange={setIsContextMenuOpen}>
      <ContextMenuTrigger render={<div className={cn('group relative flex items-center rounded-md px-1.5 py-1 transition-all duration-200 select-none', isSelected ? 'bg-interactive-selection' : 'hover:bg-interactive-hover')} onContextMenu={!isMobile && !isBuiltIn ? (e) => { e.preventDefault(); setIsContextMenuOpen(true); } : undefined} />}>
      <div className="flex min-w-0 flex-1 items-center">
        <button
          onClick={onSelect}
          className="flex min-w-0 flex-1 flex-col gap-0 rounded-sm text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          tabIndex={0}
        >
          <div className="flex items-center gap-1.5">
            <span className={cn('typography-ui-label font-normal truncate', off ? 'text-muted-foreground' : 'text-foreground')}>
              {skill.name}
            </span>
            {off === 'switch' ? (
              <span className="typography-micro shrink-0 text-muted-foreground" title={t('settings.skills.sidebar.switchedOffHint')}>
                {t('settings.skills.sidebar.switchedOff')}
              </span>
            ) : null}
            {off === 'policy' ? (
              <span
                className="typography-micro shrink-0 text-[var(--status-warning)]"
                title={t('settings.skills.sidebar.blockedByPolicyHint')}
              >
                {t('settings.skills.sidebar.blockedByPolicy')}
              </span>
            ) : null}
          </div>
        </button>

        {!isBuiltIn ? <DropdownMenu open={isMenuOpen} onOpenChange={(open) => { if (open) setIsContextMenuOpen(false); onMenuOpenChange(open); }}>
          <DropdownMenuTrigger asChild>
            <Button size="sm"
              variant="ghost"
              className="h-6 w-6 px-0 flex-shrink-0 -me-1 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 pointer-fine:hidden"
            >
              <Icon name="more" className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-fit min-w-20">
            {renderMenuItems(DropdownMenuItem)}
          </DropdownMenuContent>
        </DropdownMenu> : null}
      </div>
      </ContextMenuTrigger>
      {!isBuiltIn ? (
        <ContextMenuContent className="w-fit min-w-20">
          {renderMenuItems(ContextMenuItem)}
        </ContextMenuContent>
      ) : null}
    </ContextMenu>
  );
};
