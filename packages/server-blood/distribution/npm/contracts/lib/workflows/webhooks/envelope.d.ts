import type { InboundDelivery } from './providers.js';
export declare const openSealedEvent: (blob: Buffer, aad: string, hostPrivateKey: CryptoKey) => Promise<InboundDelivery>;
