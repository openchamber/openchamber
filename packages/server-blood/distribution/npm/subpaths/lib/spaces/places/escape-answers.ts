import { z } from 'zod';

const integration = z.looseObject({ id: z.string(), connections: z.array(z.record(z.string(), z.unknown())) });
const integrations = z.object({ data: z.array(integration) });
const plugins = z.object({ data: z.array(z.unknown()) });

export const parseIntegrationConnections = (body: string) => integrations.parse(JSON.parse(body)).data;
export const parsePluginList = (body: string) => plugins.parse(JSON.parse(body)).data;
export function sessionCookieOf(headers: Record<string, string[]>) {
  const cookie = headers['set-cookie']?.[0];
  if (cookie === undefined) throw new Error('The server inside the space set no session cookie');
  return cookie.split(';', 1)[0] ?? '';
}
