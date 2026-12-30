import React from 'react';
import { useI18n } from '@/lib/i18n';
import { Switch } from '@/components/ui/switch';
import { useMcpStore } from '@/stores/useMcpStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { McpIcon } from '@/components/icons/McpIcon';
import { runBackgroundNetworkTask } from '@/lib/background-network';
import { toast } from '@/components/ui/toast';
import { WorkStatusCollapsibleSection, WorkStatusRow, WorkStatusRowAction, WorkStatusRowFold } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';
import { WorkStatusTouchContext } from './touchContext';
import { useMcpDirectory } from '@/components/mcp/useMcpDirectory';
import { McpOAuthSignIn } from '@/components/sections/mcp/McpOAuthSignIn';

type Props = {
  sessionId: string | null;
  directory: string | null;
};

const MCP_STATUS_MAX_AGE_MS = 60_000;

type SignInRequest = { server: string; directory: string; run: number };

export const WorkStatusMcpSection: React.FC<Props> = ({ sessionId, directory: selectedDirectory }) => {
  const touch = React.useContext(WorkStatusTouchContext);
  const { t } = useI18n();
  const directory = useMcpDirectory({ sessionId, directory: selectedDirectory });

  const mcpStatus = useMcpStore(
    React.useCallback((state) => directory ? state.getStatusForDirectory(directory) : null, [directory]),
  );
  const ensureMcpFresh = useMcpStore((state) => state.ensureFresh);
  const setEnabled = useMcpStore((state) => state.setEnabled);
  const connect = useMcpStore((state) => state.connect);
  const expanded = useUIStore((state) => state.workStatusExpandedSections.mcp === true);
  const isConnected = useConfigStore((state) => state.isConnected);
  const [busyServers, setBusyServers] = React.useState<ReadonlyMap<string, 'switch' | 'retry'>>(() => new Map());
  const setBusy = React.useCallback((name: string, control: 'switch' | 'retry' | null) => {
    setBusyServers((current) => {
      const next = new Map(current);
      if (control) next.set(name, control);
      else next.delete(name);
      return next;
    });
  }, []);

  React.useEffect(() => {
    if (!directory) return;
    void runBackgroundNetworkTask(() => ensureMcpFresh({ directory, silent: true, maxAgeMs: MCP_STATUS_MAX_AGE_MS }));
  }, [directory, ensureMcpFresh, isConnected]);

  const mcpServers = React.useMemo(
    () => Object.entries(mcpStatus ?? {}).sort(([left], [right]) => left.localeCompare(right)),
    [mcpStatus],
  );
  const mcpConnected = React.useMemo(
    () => mcpServers.filter(([, entry]) => entry?.status.status === 'connected').length,
    [mcpServers],
  );

  const [signIn, setSignIn] = React.useState<SignInRequest | null>(null);
  const signInRunRef = React.useRef(0);
  const startSignIn = React.useCallback((name: string) => {
    if (!directory) return;
    signInRunRef.current += 1;
    setSignIn({ server: name, directory, run: signInRunRef.current });
  }, [directory]);

  const [activeSignInRun, setActiveSignInRun] = React.useState<number | null>(null);
  const signInRun = signIn?.run ?? null;
  const handleSignInActiveChange = React.useCallback((active: boolean) => {
    if (signInRun === null) return;
    setActiveSignInRun((current) => (active ? signInRun : current === signInRun ? null : current));
  }, [signInRun]);

  const liveSignIn = signIn
    && expanded
    && signIn.directory === directory
    && (activeSignInRun === signIn.run || mcpStatus?.[signIn.server]?.status.status === 'needs_auth')
    ? signIn
    : null;
  React.useEffect(() => {
    if (signIn && !liveSignIn) setSignIn(null);
  }, [liveSignIn, signIn]);

  const handleSignedIn = React.useCallback(async (request: SignInRequest) => {
    setSignIn((current) => (current?.run === request.run ? null : current));
    setBusy(request.server, 'switch');
    try {
      await connect(request.server, request.directory);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('settings.mcp.page.toast.connectionFailed'));
    } finally {
      setBusy(request.server, null);
    }
  }, [connect, setBusy, t]);

  const handleSignInUnavailable = React.useCallback((request: SignInRequest) => {
    setSignIn((current) => (current?.run === request.run ? null : current));
    toast.message(t('chat.workStatus.mcp.needsAuthHint'));
  }, [t]);

  const [keptInView, setKeptInView] = React.useState<ReadonlySet<string>>(() => new Set());
  const handleToggle = React.useCallback(async (name: string, next: boolean, retry = false) => {
    if (!directory) return;
    setKeptInView((current) => (current.has(name) ? current : new Set(current).add(name)));
    const status = (mcpStatus ?? {})[name]?.status.status;
    if (next && status === 'needs_auth') {
      startSignIn(name);
      return;
    }

    setBusy(name, retry ? 'retry' : 'switch');
    try {
      await setEnabled(name, next, directory);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('errorBoundary.state.unknownError'));
    } finally {
      setBusy(name, null);
    }
  }, [directory, mcpStatus, setBusy, setEnabled, startSignIn, t]);

  useReportWorkStatusPresence('mcp', mcpServers.length > 0);

  if (mcpServers.length === 0) return null;

  const needsUser = ([name, entry]: (typeof mcpServers)[number]): boolean => {
    const status = entry?.status.status;
    return status === 'connected' || status === 'needs_auth' || status === 'failed' || busyServers.has(name) || liveSignIn?.server === name || keptInView.has(name);
  };
  const leading = mcpServers.filter(needsUser);
  const ordered = [...leading, ...mcpServers.filter((server) => !needsUser(server))];

  const renderServer = ([name, entry]: (typeof mcpServers)[number]) => {
    const connected = entry?.status.status === 'connected';
    const busyControl = busyServers.get(name);
    const busy = busyControl !== undefined;
    const needsAuth = entry?.status.status === 'needs_auth';
    const failed = entry?.status.status === 'failed';
    const toggle = (
      <Switch
        checked={connected}
        disabled={busy}
        loading={busy && !(busyControl === 'retry' && failed)}
        size={touch ? 'default' : 'sm'}
        className="disabled:opacity-100"
        aria-label={t('chat.workStatus.mcp.toggle', { name })}
        onCheckedChange={(checked) => { void handleToggle(name, checked); }}
      />
    );
    const stateAction = needsAuth ? (
      <WorkStatusRowAction
        tone="warning"
        disabled={busy}
        onClick={() => startSignIn(name)}
      >
        {t('chat.workStatus.mcp.needsAuth')}
      </WorkStatusRowAction>
    ) : failed ? (
      <WorkStatusRowAction
        tone="error"
        disabled={busy}
        pending={busyControl === 'retry'}
        onClick={() => { void handleToggle(name, true, true); }}
      >
        {t('chat.workStatus.mcp.failed')}
      </WorkStatusRowAction>
    ) : null;
    const rowSignIn = liveSignIn?.server === name ? liveSignIn : null;
    return (
      <React.Fragment key={name}>
        <WorkStatusRow
          leading={touch ? undefined : toggle}
          label={name}
          labelDir="auto"
          muted={!connected}
          value={touch ? <>{stateAction}{toggle}</> : stateAction ?? undefined}
        />
        {rowSignIn ? (
          <div className={touch ? 'mb-2 ms-[2.625rem] me-2.5' : 'mx-1 mb-1'}>
            <McpOAuthSignIn
              key={rowSignIn.run}
              serverName={name}
              directory={rowSignIn.directory}
              autoStart
              showStartButton={false}
              connectLabel={t('chat.workStatus.mcp.needsAuth')}
              onConnected={() => handleSignedIn(rowSignIn)}
              onUnavailable={() => handleSignInUnavailable(rowSignIn)}
              onActiveChange={handleSignInActiveChange}
            />
          </div>
        ) : null}
      </React.Fragment>
    );
  };

  return (
    <WorkStatusCollapsibleSection
      id="mcp"
      title={t('chat.workStatus.section.mcp')}
      iconNode={<McpIcon className="size-[0.8125rem] shrink-0 text-muted-foreground" />}
      summary={`${mcpConnected}/${mcpServers.length}`}
    >
      <WorkStatusRowFold resetKey={directory} limit={leading.length} rows={ordered.map(renderServer)} />
    </WorkStatusCollapsibleSection>
  );
};
