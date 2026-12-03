import React from 'react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@/components/ui/select';
import { SettingsFieldRow } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import {
  MCP_CODEMODE_CHOICES,
  MCP_POOL_CHOICES,
  type McpCodemodeChoice,
  type McpPoolChoice,
} from '@/stores/useMcpConfigStore';

const MCP_CODEMODE_LABEL_KEYS = {
  default: 'settings.mcp.page.advanced.codemodeOption.default',
  on: 'settings.mcp.page.advanced.codemodeOption.on',
  off: 'settings.mcp.page.advanced.codemodeOption.off',
} as const;

const MCP_POOL_LABEL_KEYS = {
  default: 'settings.mcp.page.advanced.poolOption.default',
  on: 'settings.mcp.page.advanced.poolOption.on',
  off: 'settings.mcp.page.advanced.poolOption.off',
} as const;

interface McpAdvancedSharingFieldsProps {
  mcpType: 'local' | 'remote';
  codemode: McpCodemodeChoice;
  onCodemodeChange: (next: McpCodemodeChoice) => void;
  pool: McpPoolChoice;
  onPoolChange: (next: McpPoolChoice) => void;
  cwd: string;
  onCwdChange: (next: string) => void;
  onCommit: () => void;
}

export const McpAdvancedSharingFields: React.FC<McpAdvancedSharingFieldsProps> = ({
  mcpType,
  codemode,
  onCodemodeChange,
  pool,
  onPoolChange,
  cwd,
  onCwdChange,
  onCommit,
}) => {
  const { t } = useI18n();

  return (
    <>
      <SettingsFieldRow
        label={t('settings.mcp.page.advanced.codemode')}
        info={<>{t('settings.mcp.page.advanced.codemodeHint')} {t('settings.mcp.page.advanced.codemodeDefaultHint')}</>}
      >
        <Select
          value={codemode}
          onValueChange={(value) => {
            const next = MCP_CODEMODE_CHOICES.find((option) => option === value);
            if (!next) return;
            onCodemodeChange(next);
            onCommit();
          }}
        >
          <SelectTrigger
            className="max-w-[16rem]"
            aria-label={t('settings.mcp.page.advanced.codemode')}
          >
            <span className="truncate">{t(MCP_CODEMODE_LABEL_KEYS[codemode])}</span>
          </SelectTrigger>
          <SelectContent>
            {MCP_CODEMODE_CHOICES.map((option) => (
              <SelectItem key={option} value={option}>
                {t(MCP_CODEMODE_LABEL_KEYS[option])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsFieldRow>

      <SettingsFieldRow
        label={t('settings.mcp.page.advanced.pool')}
        info={t('settings.mcp.page.advanced.poolHint')}
      >
        <Select
          value={pool}
          onValueChange={(value) => {
            const next = MCP_POOL_CHOICES.find((option) => option === value);
            if (!next) return;
            onPoolChange(next);
            onCommit();
          }}
        >
          <SelectTrigger
            className="max-w-[16rem]"
            aria-label={t('settings.mcp.page.advanced.pool')}
          >
            <span className="truncate">{t(MCP_POOL_LABEL_KEYS[pool])}</span>
          </SelectTrigger>
          <SelectContent>
            {MCP_POOL_CHOICES.map((option) => (
              <SelectItem key={option} value={option}>
                {t(MCP_POOL_LABEL_KEYS[option])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsFieldRow>

      {mcpType === 'local' && (
        <SettingsFieldRow
          label={t('settings.mcp.page.advanced.cwd')}
          info={t('settings.mcp.page.advanced.cwdHint')}
        >
          <Input
            type="text"
            value={cwd}
            onChange={(e) => onCwdChange(e.target.value)}
            onBlur={onCommit}
            placeholder={t('settings.mcp.page.advanced.cwdPlaceholder')}
            aria-label={t('settings.mcp.page.advanced.cwd')}
            className="w-full max-w-[24rem] font-mono typography-meta"
            dir="ltr"
            data-bwignore="true"
            data-1p-ignore="true"
          />
        </SettingsFieldRow>
      )}
    </>
  );
};
