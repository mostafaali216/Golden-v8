import mysql from "mysql2/promise";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const txContext = new AsyncLocalStorage();

function parseDsn(dsn) {
  if (!dsn) throw new Error("DATABASE_URL is required");
  const url = new URL(dsn);
  if (!/^mysql:$/i.test(url.protocol)) throw new Error("DATABASE_URL must use mysql://");
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!database) throw new Error("DATABASE_URL must include a database name");
  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
  };
}

export async function openDb(dsn = process.env.DATABASE_URL) {
  const pool = mysql.createPool({
    ...parseDsn(dsn),
    ssl: { rejectUnauthorized: true },
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_SIZE) || 8,
    queueLimit: 0,
    supportBigNumbers: true,
    bigNumberStrings: false,
    decimalNumbers: true,
    dateStrings: true,
    timezone: "Z",
    multipleStatements: false,
  });

  const activeConnection = () => txContext.getStore() || pool;
  const db = {
    async all(sql, params = []) {
      const [rows] = await activeConnection().execute(sql, params);
      return rows;
    },
    async get(sql, params = []) {
      const rows = await this.all(sql, params);
      return rows[0];
    },
    async run(sql, params = []) {
      const [result] = await activeConnection().execute(sql, params);
      return {
        insertId: Number(result.insertId || 0),
        lastInsertRowid: Number(result.insertId || 0),
        changes: Number(result.affectedRows || 0),
      };
    },
    async transaction(fn) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const result = await txContext.run(connection, fn);
        await connection.commit();
        return result;
      } catch (error) {
        try { await connection.rollback(); } catch {}
        throw error;
      } finally {
        connection.release();
      }
    },
    async migrate() {
      const connection = await pool.getConnection();
      const projectKey = String(process.env.MANUS_PROJECT_ID || "local").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
      const lockName = `golden-migrations-${projectKey}`;
      let lockAcquired = false;
      try {
        const [lockRows] = await connection.execute("SELECT GET_LOCK(?, 60) AS acquired", [lockName]);
        if (Number(lockRows[0]?.acquired) !== 1) throw new Error("Timed out acquiring the database migration lock");
        lockAcquired = true;
        await connection.query("CREATE TABLE IF NOT EXISTS schema_migrations (id INT NOT NULL PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
        const [rows] = await connection.execute("SELECT id FROM schema_migrations");
        const done = new Set(rows.map(row => Number(row.id)));
        const files = (await readdir(join(here, "migrations")))
          .filter(name => /^\d+_[A-Za-z0-9_-]+\.sql$/.test(name))
          .map(name => ({ id: Number(name.match(/^(\d+)_/)[1]), name }))
          .sort((a, b) => a.id - b.id);
        if (!files.length) throw new Error("No numbered database migrations were found");
        for (let i = 1; i < files.length; i++) {
          if (files[i].id === files[i - 1].id) throw new Error(`Duplicate migration version: ${files[i].id}`);
        }
        for (const { id, name } of files) {
          if (done.has(id)) continue;
          const source = await readFile(join(here, "migrations", name), "utf8");
          const statements = source.split(";").map(statement => statement.trim()).filter(Boolean);
          for (const statement of statements) {
            const index = statement.match(/^CREATE\s+INDEX\s+(\w+)\s+ON\s+(\w+)\s*\((.+)\)$/is);
            if (index) {
              const [, name, table, columns] = index;
              const [found] = await connection.execute(
                "SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1",
                [table, name],
              );
              if (!found.length) await connection.query(`CREATE INDEX \`${name}\` ON \`${table}\` (${columns})`);
            } else if ((statement.match(/^ALTER\s+TABLE\s+`?(\w+)`?\s+ADD\s+COLUMN\s+`?(\w+)`?/i))) {
              const [, table, column] = statement.match(/^ALTER\s+TABLE\s+`?(\w+)`?\s+ADD\s+COLUMN\s+`?(\w+)`?/i);
              const [found] = await connection.execute(
                "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1",
                [table, column],
              );
              if (!found.length) await connection.query(statement);
            } else {
              await connection.query(statement);
            }
          }
          await connection.execute("INSERT INTO schema_migrations (id) VALUES (?)", [id]);
          done.add(id);
        }
        const [check] = await connection.query("SELECT 1 AS ok");
        if (!check?.[0]?.ok) throw new Error("Database health check failed");
      } finally {
        if (lockAcquired) await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]).catch(() => {});
        connection.release();
      }
    },
    async close() { await pool.end(); },
  };
  return db;
}

export const tx = (db, fn) => db.transaction(fn);
