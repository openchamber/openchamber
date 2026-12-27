export const areaMapsSchema = `
CREATE TABLE area_maps(project TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(project,id));
CREATE TABLE area_map_sessions(session TEXT PRIMARY KEY, project TEXT NOT NULL, areas TEXT NOT NULL, at INTEGER NOT NULL);
`;

export const landingSchema = `
CREATE TABLE landing_projects(project TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE landing_records(id TEXT PRIMARY KEY, project TEXT NOT NULL, item TEXT NOT NULL, owner TEXT NOT NULL,
  state TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL);
CREATE INDEX landing_by_state ON landing_records(state);
CREATE INDEX landing_by_item ON landing_records(item);
CREATE INDEX landing_by_owner ON landing_records(owner);
CREATE TABLE landing_copies(project TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE landing_lease(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL, start TEXT);
CREATE TABLE landing_limits(id INTEGER PRIMARY KEY, at INTEGER NOT NULL);
`;

export const budgetSchema = `
CREATE TABLE budget_projects(project TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE budget_items(id TEXT PRIMARY KEY, project TEXT NOT NULL, item TEXT NOT NULL, owner TEXT NOT NULL,
  state TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL);
CREATE INDEX budget_by_project ON budget_items(project,state,at);
CREATE INDEX budget_by_item ON budget_items(item);
CREATE TABLE budget_days(project TEXT NOT NULL, day TEXT NOT NULL, tokens INTEGER NOT NULL, cost REAL NOT NULL, PRIMARY KEY(project,day));
CREATE TABLE budget_sessions(session TEXT PRIMARY KEY, tokens INTEGER NOT NULL, cost REAL NOT NULL, at INTEGER NOT NULL);
`;

export const directionSchema = `
CREATE TABLE lead_directions(owner TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(owner,id));
CREATE TABLE lead_workers(owner TEXT NOT NULL,member TEXT NOT NULL,parent TEXT NOT NULL,session TEXT NOT NULL,
  machine TEXT,title TEXT,pool TEXT,settled INTEGER NOT NULL,tokens INTEGER,cost REAL,PRIMARY KEY(owner,member));
CREATE TABLE lead_intervals(owner TEXT NOT NULL,member TEXT NOT NULL,started INTEGER NOT NULL,ended INTEGER NOT NULL,
  PRIMARY KEY(owner,member,started));
CREATE INDEX lead_intervals_order ON lead_intervals(owner,started);
CREATE INDEX lead_direction_decisions ON lead_decisions(owner,json_extract(body,'$.directionId'),sequence);
CREATE INDEX lead_session_facts ON lead_facts(owner,json_extract(body,'$.sessionId'),sequence);
CREATE INDEX lead_pool_facts ON lead_facts(owner,json_extract(body,'$.poolId'),sequence);
`;

export const schema = `
CREATE TABLE watch_subscriptions(
  owner TEXT, id TEXT, due INTEGER, payload TEXT NOT NULL, PRIMARY KEY(owner,id));
CREATE INDEX watch_due ON watch_subscriptions(due);
CREATE TABLE watch_events(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT, id TEXT, watch TEXT, child TEXT,
  deferred INTEGER, pending INTEGER, batch TEXT, payload TEXT NOT NULL, UNIQUE(owner,id));
CREATE INDEX watch_history ON watch_events(owner,seq);
CREATE INDEX watch_quota_history ON watch_events(owner,seq) WHERE json_extract(payload,'$.source')='quota';
CREATE INDEX watch_filtered ON watch_events(owner,watch,seq);
CREATE INDEX watch_ready ON watch_events(owner,watch,seq) WHERE pending=1;
CREATE TABLE watch_deliveries(id TEXT PRIMARY KEY, owner TEXT, payload TEXT NOT NULL);

CREATE TABLE lead_decisions (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, id TEXT NOT NULL,
  supersedes TEXT, revision TEXT, body TEXT NOT NULL,
  UNIQUE(owner,id), UNIQUE(owner,supersedes), UNIQUE(owner,revision)
);
CREATE INDEX lead_decision_page ON lead_decisions(owner,sequence);
CREATE INDEX lead_decision_delivery ON lead_decisions(owner,json_extract(body,'$.messageId'));
CREATE TABLE lead_pending_answers (
  owner TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(owner,id)
);
CREATE TABLE lead_facts (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, id TEXT NOT NULL,
  body TEXT NOT NULL, UNIQUE(owner,id)
);
CREATE INDEX lead_fact_page ON lead_facts(owner,sequence);
CREATE INDEX lead_fact_order ON lead_facts(owner,json_extract(body,'$.at'),sequence);
CREATE TABLE lead_quota_cursors(owner TEXT PRIMARY KEY, cursor INTEGER NOT NULL);
CREATE TABLE lead_clocks (owner TEXT PRIMARY KEY, elapsed INTEGER NOT NULL);
CREATE TABLE lead_strategy (
  owner TEXT PRIMARY KEY, enabled INTEGER NOT NULL, elapsed INTEGER NOT NULL DEFAULT 0,
  reviewed INTEGER NOT NULL DEFAULT 0, lastReview INTEGER, error TEXT, advice TEXT
);
CREATE TABLE lead_reviews (
  owner TEXT NOT NULL, id TEXT PRIMARY KEY, at INTEGER NOT NULL, model TEXT NOT NULL,
  variant TEXT, evidence TEXT NOT NULL, body TEXT NOT NULL
);
CREATE TABLE lead_pool_snapshots (owner TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE lead_summaries (
  owner TEXT PRIMARY KEY, attempted INTEGER NOT NULL, summary TEXT NOT NULL DEFAULT '',
  through INTEGER NOT NULL DEFAULT 0, generated INTEGER, error TEXT
);

CREATE TABLE pools(id TEXT PRIMARY KEY, owner TEXT NOT NULL, active INTEGER NOT NULL, body TEXT NOT NULL, summary TEXT NOT NULL);
CREATE INDEX pool_by_owner ON pools(owner);
CREATE INDEX pool_by_activity ON pools(active);
CREATE TABLE pool_facts(
  pool TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL, author TEXT NOT NULL, search TEXT NOT NULL,
  PRIMARY KEY(pool,seq), UNIQUE(pool,body));
`;
