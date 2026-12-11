import type { SQLiteDatabase } from 'expo-sqlite';

export const DATABASE_NAME = 'dhs-table.db';

export async function initialiseDatabase(database: SQLiteDatabase) {
  await database.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await database.runAsync(
    'INSERT OR IGNORE INTO app_state (id, payload) VALUES (1, ?)',
    JSON.stringify({ classes: [], teachers: [], demands: [], placements: [], unplaced: [] }),
  );
}
