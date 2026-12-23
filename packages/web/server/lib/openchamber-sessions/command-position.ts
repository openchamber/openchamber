import { z } from 'zod';

export const commandPositionSchema = z.object({ after: z.string().min(1).nullable(), pending: z.array(z.string()) });
export type CommandPosition = z.infer<typeof commandPositionSchema>;

interface PositionClient {
  session: { inbox: { list: (input: { sessionID: string }) => Promise<readonly { id: string }[]> } };
  message: { list: (input: { sessionID: string; limit: number; order: 'desc' }) => Promise<{ data: readonly { id: string }[] }> };
}

export const readCommandPosition = async (client: PositionClient, sessionID: string): Promise<CommandPosition | undefined> => {
  try {
    const pending = (await client.session.inbox.list({ sessionID })).map(({ id }) => id);
    const { data } = await client.message.list({ sessionID, limit: 1, order: 'desc' });
    return { after: data[0]?.id ?? null, pending };
  } catch (error) {
    console.warn(`[OpenChamberSessions] could not read where a command lands in ${sessionID}; its answer may stay quiet:`, error instanceof Error ? error.message : error);
    return undefined;
  }
};
