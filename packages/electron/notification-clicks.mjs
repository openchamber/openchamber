export const NOTIFICATION_LINK_TYPE = 'notification';
const REMEMBERED_CLICKS = 200;

export const createNotificationClicks = ({ protocol }) => {
  const handlers = new Map();
  return {
    link: (id, onClick, { sessionId = '', hostId = '', messageId = '' } = {}) => {
      handlers.set(id, onClick);
      while (handlers.size > REMEMBERED_CLICKS) handlers.delete(handlers.keys().next().value);
      const query = new URLSearchParams();
      if (sessionId) query.set('session', sessionId);
      if (sessionId && hostId) query.set('host', hostId);
      if (sessionId && messageId) query.set('message', messageId);
      const search = query.size > 0 ? `?${query}` : '';
      return `${protocol}://${NOTIFICATION_LINK_TYPE}/${encodeURIComponent(id)}${search}`;
    },
    click: (id) => {
      const onClick = handlers.get(id);
      if (!onClick) return false;
      handlers.delete(id);
      onClick();
      return true;
    },
  };
};
