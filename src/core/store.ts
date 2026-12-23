/** SQLite, opened with settings that keep a message once it has been saved. */
import { DatabaseSync, type StatementSync, type SQLInputValue } from 'node:sqlite'

export type Row = Record<string, any>

export class Store {
  db: DatabaseSync
  private stmts = new Map<string, StatementSync>()
  private depth = 0

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=OFF; PRAGMA busy_timeout=3000; PRAGMA secure_delete=ON;')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS events(
        n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, stream TEXT NOT NULL, dev TEXT NOT NULL, seq INTEGER NOT NULL,
        hlc TEXT NOT NULL, key TEXT NOT NULL, head BLOB NOT NULL, sig BLOB NOT NULL, body BLOB, arrived INTEGER NOT NULL,
        open INTEGER NOT NULL DEFAULT 0, UNIQUE(stream, dev, seq));
      CREATE INDEX IF NOT EXISTS events_stream ON events(stream, n);
      CREATE INDEX IF NOT EXISTS events_locked ON events(open, stream) WHERE open=0;
      CREATE TABLE IF NOT EXISTS vv(stream TEXT, dev TEXT, seq INTEGER, id TEXT, PRIMARY KEY(stream, dev)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS heads(stream TEXT, id TEXT, PRIMARY KEY(stream, id)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS stmts(stream TEXT, dev TEXT, n INTEGER, at INTEGER, raw BLOB, sig BLOB, PRIMARY KEY(stream, dev)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS blobs(id TEXT PRIMARY KEY, size INTEGER, at INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS forks(stream TEXT, dev TEXT, seq INTEGER, a TEXT, b TEXT, PRIMARY KEY(stream, dev)) WITHOUT ROWID;
    `)
  }

  private st(sql: string): StatementSync {
    let s = this.stmts.get(sql)
    if (!s) { s = this.db.prepare(sql); this.stmts.set(sql, s) }
    return s
  }
  run(sql: string, ...a: SQLInputValue[]) { return this.st(sql).run(...a) }
  get(sql: string, ...a: SQLInputValue[]): Row | undefined { return this.st(sql).get(...a) as Row | undefined }
  all(sql: string, ...a: SQLInputValue[]): Row[] { return this.st(sql).all(...a) as Row[] }

  tx<T>(f: () => T): T {
    if (this.depth) return f()
    this.db.exec('BEGIN IMMEDIATE')
    this.depth++
    try { const r = f(); this.db.exec('COMMIT'); return r }
    catch (e) { this.db.exec('ROLLBACK'); throw e }
    finally { this.depth-- }
  }

  kv<T>(k: string): T | undefined {
    const r = this.get('SELECT v FROM kv WHERE k=?', k)
    return r ? JSON.parse(r.v) : undefined
  }
  setKv(k: string, v: unknown) {
    if (v === undefined) this.run('DELETE FROM kv WHERE k=?', k)
    else this.run('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v))
  }
  close() { this.stmts.clear(); this.db.close() }
}
