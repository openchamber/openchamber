import { describe, expect, it, vi } from 'vitest';
import { createModelSwitchOwnerNotice } from './owner-notice.js';

const move = { kind: 'model', sessionId: 'ses_child', providerId: 'zai', modelId: 'glm-5.4', toProviderId: 'openai', toModelId: 'gpt-6.2-sol' };

const createNotice = (session) => {
  const client = { session: { get: vi.fn(async () => session), synthetic: vi.fn(async () => ({})) } };
  return { tell: createModelSwitchOwnerNotice(() => client), client };
};

describe('model switch owner notice', () => {
  it('tells the session that runs a child which model it moved to, without starting a turn', async () => {
    const { tell, client } = createNotice({ id: 'ses_child', title: 'Port the parser', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_lead' } } });
    expect(await tell(move)).toBe(true);
    expect(client.session.synthetic).toHaveBeenCalledTimes(1);
    const note = client.session.synthetic.mock.calls[0][0];
    expect(note).toMatchObject({ sessionID: 'ses_lead', resume: false, metadata: { sessionId: 'ses_child', model: 'openai/gpt-6.2-sol' } });
    expect(note.text).toContain('ses_child (Port the parser) hit the limit of zai/glm-5.4 and now runs on openai/gpt-6.2-sol');
  });

  it('stays quiet for a session nobody runs, for an account switch, and when the session cannot be read', async () => {
    const plain = createNotice({ id: 'ses_child', title: 'Chat', metadata: {} });
    expect(await plain.tell(move)).toBe(false);
    const account = createNotice({ id: 'ses_child', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_lead' } } });
    expect(await account.tell({ kind: 'account', sessionId: 'ses_child', providerId: 'zai', fromAccount: 'a', toAccount: 'b', borrowed: false })).toBe(false);
    const gone = createNotice(null);
    gone.client.session.get.mockRejectedValue(new Error('not found'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await gone.tell(move)).toBe(false);
    for (const { client } of [plain, account, gone]) expect(client.session.synthetic).not.toHaveBeenCalled();
  });
});
