import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

type WorkstreamMenuSlots = {
  Item: React.ElementType;
  Separator: React.ElementType;
  Sub: React.ElementType;
  SubTrigger: React.ElementType;
  SubContent: React.ElementType;
};

export const WorkstreamMenu: React.FC<{
  slots: WorkstreamMenuSlots;
  current: string | null;
  onSelect: (workstreamId: string) => void;
  onLeave: () => void;
  onNew: () => void;
  onManage: () => void;
  triggerClassName?: string;
  itemClassName?: string;
}> = ({ slots: { Item, Separator, Sub, SubTrigger, SubContent }, current, onSelect, onLeave, onNew, onManage, triggerClassName, itemClassName }) => {
  const { t } = useI18n();
  const allWorkstreams = useSessionDisplayStore((state) => state.workstreams);
  const workstreams = allWorkstreams.filter((workstream) => workstream.archivedAt === undefined || workstream.id === current);
  const check = <Icon name="check" className="ms-auto h-4 w-4 text-foreground" />;
  return (
    <Sub>
      <SubTrigger className={triggerClassName}>
        <Icon name="stack" className="h-4 w-4" />
        <span>{t('sessions.sidebar.workstream.menu')}</span>
      </SubTrigger>
      <SubContent className="min-w-[200px]">
        {workstreams.map((workstream) => (
          <Item key={workstream.id} className={itemClassName} onClick={() => { if (current !== workstream.id) onSelect(workstream.id); }}>
            <span className="min-w-0 truncate" dir="auto">{workstream.name}</span>
            {current === workstream.id ? check : null}
          </Item>
        ))}
        {workstreams.length > 0 ? <Separator /> : null}
        <Item className={itemClassName} onClick={onNew}>
          <Icon name="add" className="h-4 w-4" />
          <span>{t('sessions.sidebar.workstream.new')}</span>
        </Item>
        <Item className={itemClassName} onClick={onManage}>
          <Icon name="edit" className="h-4 w-4" />
          <span>{t('sessions.sidebar.workstream.manage')}</span>
        </Item>
        {current ? (
          <Item className={itemClassName} onClick={onLeave}>
            <Icon name="close" className="h-4 w-4" />
            <span>{t('sessions.sidebar.workstream.leave')}</span>
          </Item>
        ) : null}
      </SubContent>
    </Sub>
  );
};
