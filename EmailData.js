const EMAIL_SHEET_NAME = 'raw_email';
// 6h is CacheService's hard max. Fine here since the underlying BigQuery
// export only refreshes once a day — worst case is up to a 6h-stale read
// right after that daily refresh.
const EMAIL_FILTER_OPTIONS_CACHE_TTL = 21600;
const EMAIL_STATS_CACHE_TTL = 21600;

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

/**
 * Distinct department / email_sender_role values, for the filter dropdowns.
 * Also includes rolesByDepartment so the Email Sender Role dropdown can be
 * narrowed to just the roles that actually belong to the selected department.
 */
function getEmailFilterOptions() {
  return withCache('emailFilterOptions:v2', EMAIL_FILTER_OPTIONS_CACHE_TTL, () => {
    const rows = getEmailData();
    const departments = [...new Set(rows.map(r => r.department).filter(Boolean))].sort();
    const roles = [...new Set(rows.map(r => r.email_sender_role).filter(Boolean))].sort();

    const rolesByDepartment = {};
    rows.forEach(row => {
      if (!row.department || !row.email_sender_role) return;
      if (!rolesByDepartment[row.department]) rolesByDepartment[row.department] = new Set();
      rolesByDepartment[row.department].add(row.email_sender_role);
    });
    Object.keys(rolesByDepartment).forEach(department => {
      rolesByDepartment[department] = [...rolesByDepartment[department]].sort();
    });

    return { departments, roles, rolesByDepartment };
  });
}

/**
 * Row-level email data for yesterday (script timezone), trimmed to just the
 * fields the dashboard's cards need. Fetched once per tab load and then
 * filtered/aggregated client-side in Email.html, so toggling the Department
 * or Email Sender Role dropdown doesn't need another server round trip.
 */
function getEmailStatsInputYesterday() {
  return withCache('emailStatsInputYesterday', EMAIL_STATS_CACHE_TTL, () => {
    const timezone = Session.getScriptTimeZone();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = Utilities.formatDate(yesterday, timezone, 'yyyy-MM-dd');

    const rows = getEmailData()
      .filter(row => Utilities.formatDate(new Date(row.email_date), timezone, 'yyyy-MM-dd') === yesterdayStr)
      .map(row => ({
        department: row.department,
        role: row.email_sender_role,
        type: String(row.email_type || '').toLowerCase(),
        count: Number(row.email_count || 0),
      }));

    return { date: yesterdayStr, rows };
  });
}

/**
 * Daily email counts for the last `days` days (ending yesterday), broken
 * down by email_type then email_category. Shape:
 *   { dates: [{key, label}], totals: [...], types: [{type, totals, categories: [{category, totals}]}] }
 * Types/categories are discovered from the data (not hardcoded) so new
 * values in the sheet show up automatically.
 */
function getEmailDailyBreakdown(days) {
  const dayCount = days || 8;

  return withCache(`emailDailyBreakdown:${dayCount}`, EMAIL_STATS_CACHE_TTL, () => {
    const timezone = Session.getScriptTimeZone();

    const dates = []; // most recent first
    const cursor = new Date();
    cursor.setDate(cursor.getDate() - 1); // start from yesterday
    for (let i = 0; i < dayCount; i++) {
      const d = new Date(cursor);
      d.setDate(d.getDate() - i);
      dates.push({
        key: Utilities.formatDate(d, timezone, 'yyyy-MM-dd'),
        label: Utilities.formatDate(d, timezone, 'EEE, dd MMM'),
      });
    }
    const dateKeys = dates.map(d => d.key);
    const dateKeySet = new Set(dateKeys);

    const totalsByDate = {};
    dateKeys.forEach(k => { totalsByDate[k] = 0; });

    const typeBuckets = {}; // type -> { totalsByDate, categories: { category -> totalsByDate } }

    getEmailData().forEach(row => {
      const rowDateKey = Utilities.formatDate(new Date(row.email_date), timezone, 'yyyy-MM-dd');
      if (!dateKeySet.has(rowDateKey)) return;

      const type = row.email_type || 'Unknown';
      const category = row.email_category || 'Unspecified';
      const count = Number(row.email_count || 0);

      totalsByDate[rowDateKey] += count;

      if (!typeBuckets[type]) typeBuckets[type] = { totalsByDate: {}, categories: {} };
      typeBuckets[type].totalsByDate[rowDateKey] = (typeBuckets[type].totalsByDate[rowDateKey] || 0) + count;

      if (!typeBuckets[type].categories[category]) typeBuckets[type].categories[category] = {};
      typeBuckets[type].categories[category][rowDateKey] =
        (typeBuckets[type].categories[category][rowDateKey] || 0) + count;
    });

    const preferredTypeOrder = ['Inbound', 'Outbound', 'Draft'];
    const types = [
      ...preferredTypeOrder.filter(t => typeBuckets[t]),
      ...Object.keys(typeBuckets).filter(t => !preferredTypeOrder.includes(t)).sort(),
    ];

    const sumAcrossDates = obj => dateKeys.reduce((s, k) => s + (obj[k] || 0), 0);

    const typeRows = types.map(type => {
      const bucket = typeBuckets[type];
      const categoryNames = Object.keys(bucket.categories)
        .sort((a, b) => sumAcrossDates(bucket.categories[b]) - sumAcrossDates(bucket.categories[a]));

      return {
        type,
        totals: dateKeys.map(k => bucket.totalsByDate[k] || 0),
        categories: categoryNames.map(category => ({
          category,
          totals: dateKeys.map(k => bucket.categories[category][k] || 0),
        })),
      };
    });

    return {
      dates,
      totals: dateKeys.map(k => totalsByDate[k]),
      types: typeRows,
    };
  });
}

function testGetData() {
  const data = getEmailData();
  Logger.log(data);
}
