// Stub for bundle-replacement APKs (Drive APK has no expo-sqlite native
// module). Keeps only meta flags and visited cells in memory for the
// session; footprint points/aggregates are not stored, so footprint
// history is empty and nothing persists across restarts.
// Only used with MR_STUB_NATIVE=1.
const meta = new Map();
const visitedCells = new Map();

function normalize(sql) {
  return String(sql).replace(/\s+/g, ' ').trim();
}

const db = {
  async execAsync() {},
  async withTransactionAsync(work) {
    await work();
  },
  async runAsync(sql, ...params) {
    const q = normalize(sql);
    if (/^INSERT INTO meta \(key, value\) VALUES \(\?, \?\)/i.test(q)) {
      meta.set(params[0], params[1]);
    } else if (/^INSERT INTO meta \(key, value\) VALUES \('([^']+)', \?\)/i.test(q)) {
      meta.set(q.match(/VALUES \('([^']+)'/i)[1], params[0]);
    } else if (/^INSERT OR REPLACE INTO meta \(key, value\) VALUES \('([^']+)', '([^']*)'\)/i.test(q)) {
      const m = q.match(/VALUES \('([^']+)', '([^']*)'\)/i);
      meta.set(m[1], m[2]);
    } else if (/^DELETE FROM meta WHERE key = '([^']+)'/i.test(q)) {
      meta.delete(q.match(/key = '([^']+)'/i)[1]);
    } else if (/^INSERT INTO visited_cells/i.test(q)) {
      const [cell, firstDate, lastDate] = params;
      const existing = visitedCells.get(cell);
      visitedCells.set(cell, {
        cell,
        first_date: existing && existing.first_date < firstDate ? existing.first_date : firstDate,
        last_date: existing && existing.last_date > lastDate ? existing.last_date : lastDate,
      });
    } else if (/^DELETE FROM visited_cells/i.test(q)) {
      visitedCells.clear();
    }
    return { changes: 0, lastInsertRowId: 0 };
  },
  async getFirstAsync(sql, ...params) {
    const q = normalize(sql);
    if (/FROM meta WHERE key = \?/i.test(q)) {
      return meta.has(params[0]) ? { value: meta.get(params[0]) } : null;
    }
    const literal = q.match(/FROM meta WHERE key = '([^']+)'(?: AND value = '([^']*)')?/i);
    if (literal) {
      if (!meta.has(literal[1])) return null;
      if (literal[2] !== undefined && meta.get(literal[1]) !== literal[2]) return null;
      return { value: meta.get(literal[1]) };
    }
    return null;
  },
  async getAllAsync(sql) {
    const q = normalize(sql);
    if (/FROM visited_cells/i.test(q)) {
      return Array.from(visitedCells.values());
    }
    return [];
  },
};

async function openDatabaseAsync() {
  return db;
}

module.exports = { openDatabaseAsync };
