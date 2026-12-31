import { templateOfTrackerUrl } from '../trackers/extension-descriptor.js';
import type { LinksContribution } from '@openchamber/sdk';
import type { GuestInlineWidgetContribution } from '../../../inline-widget.js';
type DeclaredLinks = Pick<LinksContribution, 'action'> & {
    [Key in 'identifier' | 'urls']?: LinksContribution[Key] | undefined;
};
export declare const toPublicLinks: (links: DeclaredLinks) => {
    action: LinksContribution['action'];
    keys: string[];
    urls: {
        origin: any;
        identifierPattern: string;
        patterns: any;
        itemTemplate: any;
    } | null;
};
type SentLinks = {
    action: LinksContribution['action'];
    keys: string[];
    urls: {
        origin: string;
        identifierPattern: string;
        patterns: Parameters<typeof templateOfTrackerUrl>[0][];
    } | null;
};
export declare const rebuildPublicLinks: ({ action, keys, urls }: SentLinks) => {
    action: LinksContribution['action'];
    keys: string[];
    urls: {
        origin: any;
        identifierPattern: string;
        patterns: any;
        itemTemplate: any;
    } | null;
} | null;
type DeclaredInlineWidget = Pick<GuestInlineWidgetContribution, 'name' | 'description' | 'args'> & {
    triggers?: {
        urls?: NonNullable<GuestInlineWidgetContribution['triggers']>['urls'] | undefined;
    } | undefined;
    widget?: GuestInlineWidgetContribution['widget'] | undefined;
    content?: GuestInlineWidgetContribution['content'] | undefined;
};
export declare const toPublicInlineWidgets: (widgets: DeclaredInlineWidget[]) => {
    name: string;
    description: string;
    args: string[];
    urls: {
        origin: any;
        identifierPattern: string;
        patterns: any;
    } | null;
    widget: NonNullable<GuestInlineWidgetContribution['widget']> | null;
    content: boolean;
}[];
type SentInlineWidget = Pick<GuestInlineWidgetContribution, 'name' | 'description' | 'args'> & {
    urls: {
        origin: string;
        identifierPattern: string;
        patterns: Parameters<typeof templateOfTrackerUrl>[0][];
    } | null;
    widget: unknown;
    content: boolean;
};
export declare const rebuildPublicInlineWidget: ({ name, description, args, urls, widget, content }: SentInlineWidget) => {
    name: string;
    description: string;
    args: string[];
    urls: {
        origin: any;
        identifierPattern: string;
        patterns: any;
    } | null;
    widget: NonNullable<GuestInlineWidgetContribution['widget']> | null;
    content: boolean;
} | null;
export {};
