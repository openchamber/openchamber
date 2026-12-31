export interface PermissionRule {
    action: string;
    resource: string;
    effect: 'allow' | 'deny' | 'ask';
}
export declare const actionMatches: (action: string, pattern: string) => boolean;
export declare const isActionDenied: (rules: readonly PermissionRule[], action: string) => boolean;
