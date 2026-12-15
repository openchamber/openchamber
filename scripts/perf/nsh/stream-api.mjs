// external: https://github.com/anomalyco/opencode/blob/v2.5.1/packages/server/src/handlers/message.ts
const cursor = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const decode = value => JSON.parse(Buffer.from(value, 'base64url').toString());
const listRoutes = new Set(['agent', 'command', 'form', 'mcp', 'model', 'permission/request', 'provider', 'skill',
  'vcs/status', 'vcs/diff', 'shell', 'reference']);

function sessionPage(plan, query) {
  const { cursor: token, limit = 50, ...params } = query;
  const { anchor, ...filter } = token ? decode(token) : params;
  const previous = anchor?.direction === 'previous';
  const direction = (filter.order === 'asc') !== previous ? 1 : -1;
  const rows = [];
  const compare = (a, b) => direction * (a.time.updated - b.time.updated || (a.id === b.id ? 0 : a.id > b.id ? 1 : -1));
  const boundary = anchor && { id: anchor.id, time: { updated: anchor.time } };
  for (const item of plan.sessions.values()) {
    if (boundary && compare(item, boundary) <= 0) continue;
    if (filter.directory && item.location.directory !== filter.directory) continue;
    if (filter.project && item.projectID !== filter.project) continue;
    if (filter.subpath && item.subpath !== filter.subpath) continue;
    if (filter.parentID && (item.parentID ?? 'null') !== filter.parentID) continue;
    if (filter.archived && Boolean(item.time.archived) !== (filter.archived === 'true')) continue;
    if (filter.search && !item.title?.toLowerCase().includes(filter.search.toLowerCase())) continue;
    rows.push(item);
  }
  const data = rows.sort(compare).slice(0, Number(limit));
  if (previous) data.reverse();
  const anchorAt = (row, direction) => cursor({ ...filter, anchor: { id: row.id, time: row.time.updated, direction } });
  return { data, cursor: data.length ? { previous: anchorAt(data[0], 'previous'), next: anchorAt(data.at(-1), 'next') } : {} };
}

function messagePage(dataset, plan, sessionID, query) {
  const { order = 'desc', direction = 'next', id } = query.cursor ? decode(query.cursor) : query;
  const limit = Math.min(200, Number(query.limit ?? 50));
  const previous = direction === 'previous';
  const newest = (order === 'desc') !== previous;
  const live = plan.live.get(sessionID);
  // A step crossing the cutoff exists in both sources. Preserve its DB position.
  const appended = live ? [...live.values()].filter(m => m.time.created >= dataset.cutoffMs) : [];
  const boundary = id && appended.findIndex(m => m.id === id);
  const tail = appended.filter((item, i) => (!query.type || query.type === item.type)
    && (!id || (newest ? i < boundary : i > boundary)));
  const size = newest ? limit - tail.length : boundary >= 0 ? 0 : limit;
  const anchorID = boundary === -1 ? id : undefined;
  const historic = size > 0 ? dataset.messages(sessionID, {
    limit: size, type: query.type, ...(newest ? { before: anchorID } : { after: anchorID, order: 'asc' }),
  }).items.map(item => live?.get(item.id) ?? item) : [];
  const rows = historic.concat(tail);
  const data = newest ? rows.slice(-limit).reverse() : rows.slice(0, limit);
  if (previous) data.reverse();
  const anchor = (row, direction) => cursor({ id: row.id, order, direction });
  return { data, cursor: data.length ? { previous: anchor(data[0], 'previous'), next: anchor(data.at(-1), 'next') } : {} };
}

export function readApi({ dataset, plan, root, route, query, headers, reads }) {
  const directory = query['location[directory]'] ?? decodeURIComponent(headers['x-opencode-directory'] ?? root);
  const location = { directory };
  const count = key => { reads[key] = (reads[key] ?? 0) + 1; };
  switch (route) {
    case 'info': return { version: '2.5.1', pid: 0, urls: [], paths: { tmp: root } };
    case 'project': return dataset.projects.filter(p => query.archived === 'true' || !p.time.archived);
    case 'location': {
      const project = dataset.projects.find(p => p.canonical === directory || p.sandboxes?.includes(directory));
      return { directory, project: { directory, canonical: project?.canonical ?? directory, id: project?.id ?? 'global' } };
    }
    case 'plugin': return { location, data: [{ id: 'fixture', source: { type: 'builtin' }, features: {}, state: { status: 'active' } }] };
    case 'config':
    case 'config/shell': return [];
    case 'credential':
    case 'permission/saved':
    case 'experimental/job': return { data: [] };
    case 'model/default':
    case 'vcs/base': return { location, data: null };
    case 'vcs': return { location, data: { branch: {} } };
    case 'session/active':
      count('active');
      return { data: Object.fromEntries([...plan.active].map(id => [id, { type: 'running' }])) };
    case 'session':
      count('list');
      return sessionPage(plan, query);
  }
  if (listRoutes.has(route)) return { location, data: [] };
  const match = /^session\/([^/]+)(?:\/(message|inbox|form|permission)(?:\/([^/]+))?)?$/.exec(route);
  if (!match) { count('unsupported'); return; }
  const [, id, resource, messageID] = match;
  const session = plan.sessions.get(id);
  if (!session) { count('missingSession'); return; }
  if (!resource) { count('session'); return { data: session }; }
  if (resource !== 'message') return { data: [] };
  if (!messageID) {
    count(query.cursor ? 'page' : 'messages');
    return messagePage(dataset, plan, id, query);
  }
  count('message');
  const data = plan.live.get(id)?.get(messageID) ?? dataset.message?.(id, messageID);
  if (data) return { data };
  count('missingMessage');
}
