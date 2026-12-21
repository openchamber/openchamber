// A completed Effect cache lookup retains its caller's tracing context, including
// whole session histories. Keep only the synchronous statement on this connection.
export const cacheStatements = (db, capacity, ttlMs) => {
  const statements = new Map();
  return (sql) => {
    const entry = statements.get(sql);
    if (entry) {
      statements.delete(sql);
      if (entry.expiresAt > Date.now()) {
        statements.set(sql, entry);
        return entry.statement;
      }
    }
    const statement = db.prepare(sql);
    if (capacity > 0 && ttlMs > 0) {
      if (statements.size >= capacity) statements.delete(statements.keys().next().value);
      statements.set(sql, { statement, expiresAt: Date.now() + ttlMs });
    }
    return statement;
  };
};
