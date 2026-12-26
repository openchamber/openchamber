import type { DeviceInfo } from '@/lib/device';
import type { Agent } from '@/lib/opencode/model';
import type { UIStore } from '@/stores/ui/types';
import type { useI18n } from '@/lib/i18n';
import type { IslandSink, OverlaySink } from './islandHub';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { MobileAppActions } from '@/apps/mobileAppContext';
import type { GuestToolRule } from '@/lib/guests/tool-presentation';
import type { ToolPart } from '@/lib/opencode/model';
import type { NativeUserEnvironment } from './user/userEnvironment';
import type { NativeAssistantEnvironment } from './assistant/assistantEnvironment';
import type { NoticeEnvironment } from './rows/noticeEnvironment';
import type { ToolSkill } from '../../message/parts/staticToolDetails';

export type I18nValue = ReturnType<typeof useI18n>;

export type NativeContext = {
    readonly islands: IslandSink;
    readonly overlays?: OverlaySink;
    readonly i18n: I18nValue;
    readonly device: DeviceInfo;
    readonly directory: string | undefined;
    readonly sessionId: string;
    readonly agents: readonly Pick<Agent, 'name' | 'displayName' | 'native'>[];
    readonly conversationOnlyRewind?: boolean;
    readonly settings?: {
        readonly showToolFileIcons?: boolean;
        readonly showReasoningTraces?: boolean;
        readonly collapsibleThinkingBlocks?: boolean;
        readonly showSplitAssistantMessageActions?: boolean;
        readonly collapsibleUserMessages?: boolean;
        readonly userMessageRenderingMode?: 'plain' | 'markdown';
        readonly timeFormatPreference?: UIStore['timeFormatPreference'];
        readonly stickyUserHeader?: boolean;
    };
    readonly user?: NativeUserEnvironment;
    readonly assistant?: NativeAssistantEnvironment;
    readonly notices?: NoticeEnvironment;
    readonly toolRows?: {
        readonly runtime: RuntimeAPIs | null;
        readonly mobileActions: MobileAppActions | null;
        readonly openChatLink: (url: string) => void;
        readonly openSubtask?: (sessionId: string, label: string, isMobile: boolean) => void;
        readonly skills: readonly ToolSkill[];
        readonly themeVariant: 'light' | 'dark';
        readonly resolvePresentation: (name: string) => GuestToolRule | null;
        readonly resolveAccent?: (part: ToolPart) => string | undefined;
        readonly clockPaused?: boolean;
        readonly callsAwaitingPermission?: ReadonlySet<string>;
    };
};

export interface NativeView<Input> {
    readonly element: HTMLElement;
    update(input: Input, context: NativeContext): void;
    dispose(): void;
}
