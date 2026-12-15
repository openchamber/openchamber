import React from 'react';

import { publishChatGuestScope, removeChatGuestScope, type ChatGuestScope } from '@/lib/guests/machine-scope-context';

type ChatGuestScopeFields = Omit<ChatGuestScope, 'columnKey'>;

export const useChatGuestScopeColumn = (fields: ChatGuestScopeFields): ChatGuestScope => {
  const columnKey = React.useMemo(() => Symbol('chat-guest-scope'), []);
  const scope = React.useMemo(() => publishChatGuestScope(columnKey, fields), [columnKey, fields]);
  React.useEffect(() => {
    publishChatGuestScope(columnKey, fields);
    return () => removeChatGuestScope(columnKey);
  }, [columnKey, fields]);
  return scope;
};
