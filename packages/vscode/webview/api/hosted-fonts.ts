import type { HostedFontsAPI } from '@openchamber/ui/lib/api/hosted-fonts';

const unsupported = async (): Promise<never> => {
  throw new Error('Server-hosted fonts are unavailable in the VS Code runtime');
};

export const createVSCodeHostedFontsAPI = (): HostedFontsAPI => ({
  list: async () => ({ status: 'unsupported' }),
  upload: unsupported,
  read: async () => ({ status: 'unsupported' }),
  remove: unsupported,
});
