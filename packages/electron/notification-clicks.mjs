export const NOTIFICATION_LINK_TYPE = 'notification';
const REMEMBERED_CLICKS = 200;

export const createNotificationClicks = ({ protocol }) => {
  const handlers = new Map();
  return {
    link: (id, onClick) => {
      handlers.set(id, onClick);
      while (handlers.size > REMEMBERED_CLICKS) handlers.delete(handlers.keys().next().value);
      return `${protocol}://${NOTIFICATION_LINK_TYPE}/${encodeURIComponent(id)}`;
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
