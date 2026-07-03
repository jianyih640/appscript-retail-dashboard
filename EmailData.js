const EMAIL_SHEET_NAME = 'raw_email';
const EMAIL_FILTER_OPTIONS_CACHE_TTL = 1800; // 30 min — distinct values change rarely
const EMAIL_STATS_CACHE_TTL = 300; // 5 min — balances freshness vs. avoiding a full re-scan

/** Reads cachedKey from the shared script cache, computing and storing it if missing. */
function withCache(cacheKey, ttlSeconds, compute) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(cacheKey);
  if (cached !== null) return JSON.parse(cached);

  const result = compute();
  cache.put(cacheKey, JSON.stringify(result), ttlSeconds);
  return result;
}

/** Data for the Email tab. Only sheet wired up so far. */
function getEmailData() {
  return getData(EMAIL_SHEET_NAME);
}

/** Distinct department / email_sender_role values, for the filter dropdowns. */
function getEmailFilterOptions() {
  return withCache('emailFilterOptions', EMAIL_FILTER_OPTIONS_CACHE_TTL, () => {
    const rows = getEmailData();
    const departments = [...new Set(rows.map(r => r.department).filter(Boolean))].sort();
    const roles = [...new Set(rows.map(r => r.email_sender_role).filter(Boolean))].sort();
    return { departments, roles };
  });
}

/**
 * Email volume for yesterday (script timezone), broken down by email_type.
 * Optionally scoped to a department and/or email_sender_role (pass '' or
 * omit for "All"). Returned as one object so the dashboard can fetch it in
 * a single google.script.run round trip instead of one per card.
 */
function getEmailStatsYesterday(department, role) {
  const cacheKey = `emailStatsYesterday:${department || ''}:${role || ''}`;

  return withCache(cacheKey, EMAIL_STATS_CACHE_TTL, () => {
    const timezone = Session.getScriptTimeZone();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = Utilities.formatDate(yesterday, timezone, 'yyyy-MM-dd');

    const stats = { date: yesterdayStr, total: 0, inbound: 0, outbound: 0, draft: 0 };

    getEmailData().forEach(row => {
      const rowDateStr = Utilities.formatDate(new Date(row.email_date), timezone, 'yyyy-MM-dd');
      if (rowDateStr !== yesterdayStr) return;
      if (department && row.department !== department) return;
      if (role && row.email_sender_role !== role) return;

      const count = Number(row.email_count || 0);
      stats.total += count;

      const type = String(row.email_type || '').toLowerCase();
      if (type === 'inbound') stats.inbound += count;
      else if (type === 'outbound') stats.outbound += count;
      else if (type === 'draft') stats.draft += count;
    });

    return stats;
  });
}

function testGetData() {
  const data = getEmailData();
  Logger.log(data);
}
