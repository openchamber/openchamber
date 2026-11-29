import type { DeviceInfo } from '@/lib/device';
import type { useI18n } from '@/lib/i18n';
import type { UIStore } from '@/stores/ui/types';
import type { IslandSink } from './islandHub';

export type I18nValue = ReturnType<typeof useI18n>;

export type NativeContext = {
    readonly islands: IslandSink;
    readonly i18n: I18nValue;
    readonly device: DeviceInfo;
    readonly directory: string | undefined;
    readonly sessionId: string;
    readonly settings?: {
        readonly showToolFileIcons?: boolean;
        readonly showReasoningTraces?: boolean;
        readonly collapsibleUserMessages?: boolean;
        readonly userMessageRenderingMode?: 'plain' | 'markdown';
        readonly timeFormatPreference?: UIStore['timeFormatPreference'];
    };
};

export interface NativeView<Input> {
    readonly element: HTMLElement;
    update(input: Input, context: NativeContext): void;
    dispose(): void;
}
