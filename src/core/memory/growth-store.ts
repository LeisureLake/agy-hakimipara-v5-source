type Database = {
  prepareCached(sql: string): {
    get(scope: string): { state: string } | undefined;
    all(): { scope: string }[];
    run(...args: string[]): unknown;
  };
};
// Scope authorization belongs to the growth service. No persistent cache:
// erasure from other connections must be visible on the next read.
export function createGrowthStore(db: Database) {
  function read(scope: string) {
    const row = db.prepareCached('SELECT state FROM personality_growth WHERE scope=?').get(scope);
    if (!row) return null;
    try {
      const s = JSON.parse(row.state);
      return s &&
        Array.isArray(s.blocked) &&
        Array.isArray(s.history) &&
        s.evidence &&
        typeof s.evidence === 'object'
        ? s
        : null;
    } catch {
      return null;
    }
  }
  function save(scope: string, s: object) {
    db.prepareCached(
      'INSERT INTO personality_growth(scope,state) VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET state=excluded.state',
    ).run(scope, JSON.stringify(s));
  }
  function remove(scope: string) {
    db.prepareCached('DELETE FROM personality_growth WHERE scope=?').run(scope);
  }
  function scopes() {
    return db.prepareCached('SELECT scope FROM personality_growth').all();
  }
  return { read, save, remove, scopes };
}
