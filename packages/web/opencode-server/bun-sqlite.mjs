import { DatabaseSync } from 'node:sqlite';

export class Database {
  #db;

  constructor(filename, options = {}) {
    this.#db = new DatabaseSync(filename, { readOnly: options.readonly === true, enableForeignKeyConstraints: false });
  }

  get inTransaction() {
    return this.#db.isTransaction;
  }

  query(sql) {
    const statement = this.#db.prepare(sql);
    return {
      all: (...params) => statement.all(...params),
      get: (...params) => statement.get(...params) ?? null,
    };
  }

  run(sql) {
    this.#db.exec(sql);
  }

  close() {
    this.#db.close();
  }
}
