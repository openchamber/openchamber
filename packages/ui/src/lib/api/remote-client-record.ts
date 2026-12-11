export interface RemoteClientRecord {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  expiresAt?: string | null;
  clientKind?: string | null;
  authMethod?: string | null;
  issuedBy?: string | null;
  usable?: boolean;
  pairingId?: string | null;
  deviceName?: string | null;
  devicePlatform?: string | null;
  usesRelay?: boolean;
  lastTransport?: 'relay' | 'direct' | null;
  agentsOff?: boolean;
}

export interface HubAgentsAPI {
  setAgentsOff(id: string, agentsOff: boolean): Promise<void>;
}
