import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Customer, Product, Settings, SimOrder, ApiLogEntry } from './types';

/** Serializable copy of the simulator state (sockets are live-only and never saved). */
export interface SimSnapshot {
  settings: Settings;
  customers: Customer[];
  products: Product[];
  orders: SimOrder[];
  apiLog: ApiLogEntry[];
  nextOrderId: number;
}

/** Persistence port. SQLite is the only adapter; a fake can replace it. */
export interface StateRepository {
  load(): SimSnapshot | null;
  save(snapshot: SimSnapshot): void;
}

const DB_FILE = path.join(process.cwd(), 'data', 'aramnet-sim.sqlite');

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS sim_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`;

type SqliteDatabase = InstanceType<typeof Database>;

/** One handle per process, shared by the custom server and the Next bundles. */
const globalForDb = globalThis as unknown as { __aramnetSqlite?: SqliteDatabase };

function getDatabase(): SqliteDatabase {
  if (!globalForDb.__aramnetSqlite) {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    const db = new Database(DB_FILE);
    db.pragma('journal_mode = WAL');
    db.exec(CREATE_TABLE);
    globalForDb.__aramnetSqlite = db;
  }
  return globalForDb.__aramnetSqlite;
}

export class SqliteStateRepository implements StateRepository {
  private readonly loadStmt;
  private readonly saveStmt;

  constructor(db: SqliteDatabase = getDatabase()) {
    this.loadStmt = db.prepare<[], { state_json: string }>(
      'SELECT state_json FROM sim_state WHERE id = 1',
    );
    this.saveStmt = db.prepare<{ state_json: string; updated_at: string }>(
      `INSERT INTO sim_state (id, state_json, updated_at) VALUES (1, @state_json, @updated_at)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
    );
  }

  load(): SimSnapshot | null {
    const row = this.loadStmt.get();
    if (!row) return null;
    try {
      return JSON.parse(row.state_json) as SimSnapshot;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`aramnet-sim.sqlite state_json is not valid JSON: ${message}`);
    }
  }

  save(snapshot: SimSnapshot): void {
    this.saveStmt.run({
      state_json: JSON.stringify(snapshot),
      updated_at: new Date().toISOString(),
    });
  }
}
