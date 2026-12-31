import type { PublicSocketBinding } from '@openchamber/sdk';
import type { SocketBinding as ManifestSocketBinding } from '@openchamber/sdk';
type SocketBinding = Pick<ManifestSocketBinding, 'id'> & Partial<Pick<ManifestSocketBinding, 'candidatesByPlatform'>>;
type SocketOptions = {
    platform?: NodeJS.Platform;
    access?: ((candidate: string) => Promise<void>) | undefined;
    home?: string;
};
type BindingOptions = SocketOptions & {
    override?: string | null | undefined;
};
export declare const expandHomePath: (value: string, home?: string) => string;
export declare const resolveSocketBinding: (binding: SocketBinding, options?: BindingOptions) => Promise<any>;
export declare const buildPublicSocketBindings: (bindings: SocketBinding[], overrides?: Record<string, string>, options?: SocketOptions) => Promise<PublicSocketBinding[]>;
export declare const resolveServiceSocketEnv: (bindings: SocketBinding[], overrides?: Record<string, string>, options?: SocketOptions) => Promise<Record<string, string>>;
export {};
