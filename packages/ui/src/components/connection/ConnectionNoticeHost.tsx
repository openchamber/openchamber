import React from 'react';
import { registerConnectionNoticeHost } from './connectionRecovery';

export const ConnectionNoticeHost: React.FC = () => {
  return <div ref={registerConnectionNoticeHost} className="chat-input-column empty:hidden" />;
};
