import { openDb as openSqliteDb } from "./sqlite-source-db.js";

function sqliteSql(sql) {
  return sql
    .replace(/NOW\(\)/gi, "CURRENT_TIMESTAMP")
    .replace(/CHAR_LENGTH\(/gi, "LENGTH(")
    .replace(/CAST\(([^)]+) AS CHAR\)/gi, "CAST($1 AS TEXT)")
    .replace(/DATE_SUB\(CURRENT_TIMESTAMP,\s*INTERVAL\s+\?\s+(DAY|HOUR)\)/gi, (_m, unit) => `datetime('now', '-' || ? || ' ${unit.toLowerCase()}s')`)
    .replace(/DATE_SUB\(CURRENT_TIMESTAMP,\s*INTERVAL\s+(\d+)\s+(DAY|HOUR)\)/gi, (_m, amount, unit) => `datetime('now', '-${amount} ${unit.toLowerCase()}s')`)
    .replace(/DATE_FORMAT\(CURRENT_TIMESTAMP,\s*'%Y-%m-01'\)/gi, "strftime('%Y-%m-01','now')")
    .replace(/\s+FOR UPDATE\b/gi, "")
    .replace(/INSERT INTO pricing \(`key`,value\) VALUES \(\?,\?\) ON DUPLICATE KEY UPDATE value=VALUES\(value\)/gi,
      "INSERT INTO pricing (`key`,value) VALUES (?,?) ON CONFLICT(`key`) DO UPDATE SET value=excluded.value")
    .replace(/INSERT INTO custody \(technician_id,item_name,quantity,unit\) VALUES \(\?,\?,\?,\?\) ON DUPLICATE KEY UPDATE quantity=quantity\+VALUES\(quantity\), updated_at=CURRENT_TIMESTAMP/gi,
      "INSERT INTO custody (technician_id,item_name,quantity,unit) VALUES (?,?,?,?) ON CONFLICT(technician_id,item_name) DO UPDATE SET quantity=quantity+excluded.quantity, updated_at=CURRENT_TIMESTAMP")
    .replace(/INSERT INTO custody \(technician_id,item_name,quantity\) VALUES \(\?,\?,\?\) ON DUPLICATE KEY UPDATE quantity=VALUES\(quantity\), updated_at=CURRENT_TIMESTAMP/gi,
      "INSERT INTO custody (technician_id,item_name,quantity) VALUES (?,?,?) ON CONFLICT(technician_id,item_name) DO UPDATE SET quantity=excluded.quantity, updated_at=CURRENT_TIMESTAMP");
}

// MySQL prepared statements reject numeric placeholders in LIMIT/OFFSET; emulate that
// production contract in this isolated SQLite adapter to make pagination regressions fail tests.
function assertMysqlLimitSafe(sql) {
  if (!/\b(?:LIMIT|OFFSET)\s+\?/i.test(sql)) return;
  const error = new Error("Incorrect arguments to LIMIT");
  error.code = "ER_WRONG_ARGUMENTS";
  throw error;
}

const storedObjects = new Map();
process.env.MANUS_API_URL = "https://storage.test";
process.env.MANUS_API_KEY = "isolated-test-key";
const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input);
  if (url.hostname !== "storage.test") return nativeFetch(input, init);
  if (url.pathname.startsWith("/v1/storage/presign/")) {
    const operation = url.pathname.endsWith("/put") ? "put" : "get";
    const key = url.searchParams.get("path");
    return Response.json({ url: `https://storage.test/object/${operation}/${encodeURIComponent(key)}` });
  }
  if (url.pathname.startsWith("/object/put/")) {
    storedObjects.set(decodeURIComponent(url.pathname.slice("/object/put/".length)), Buffer.from(init.body));
    return new Response(null, { status: 200 });
  }
  if (url.pathname.startsWith("/object/get/")) {
    const bytes = storedObjects.get(decodeURIComponent(url.pathname.slice("/object/get/".length)));
    return bytes ? new Response(bytes, { status: 200 }) : new Response(null, { status: 404 });
  }
  return new Response("unexpected test storage request", { status: 500 });
};

export function openDb(file = ":memory:") {
  const raw = openSqliteDb(file);
  return {
    prepare: (...args) => raw.prepare(...args),
    async all(sql, params = []) { assertMysqlLimitSafe(sql); return raw.prepare(sqliteSql(sql)).all(...params); },
    async get(sql, params = []) { return raw.prepare(sqliteSql(sql)).get(...params); },
    async run(sql, params = []) {
      const result = raw.prepare(sqliteSql(sql)).run(...params);
      return { insertId: Number(result.lastInsertRowid), lastInsertRowid: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    async transaction(fn) {
      raw.exec("BEGIN IMMEDIATE");
      try { const value = await fn(); raw.exec("COMMIT"); return value; }
      catch (error) { raw.exec("ROLLBACK"); throw error; }
    },
    close() { raw.close(); },
  };
}
