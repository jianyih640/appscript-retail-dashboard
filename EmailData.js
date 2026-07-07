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
  if (cached !== null) {
    try {
      return JSON.parse(unzip_(cached));
    } catch (err) {
      // Old/corrupt entry (e.g. pre-compression format) — fall through and recompute.
    }
  }

  const result = compute();
  try {
    cache.put(cacheKey, zip_(result), ttlSeconds);
  } catch (err) {
    // Value still over CacheService's ~100KB/key cap even compressed, or the
    // cache is unavailable — serve the computed result uncached rather than
    // throwing (this is what caused "Argument too large: value").
  }
  return result;
}

/** gzip + base64 so large payloads fit under CacheService's per-key size cap. */
function zip_(obj) {
  const gz = Utilities.gzip(Utilities.newBlob(JSON.stringify(obj)));
  return Utilities.base64Encode(gz.getBytes());
}

function unzip_(str) {
  const blob = Utilities.newBlob(Utilities.base64Decode(str), 'application/x-gzip');
  return Utilities.ungzip(blob).getDataAsString();
}

/**
 * Clears every cache key the Email tab reads, so the next load recomputes
 * straight from the sheet. Called by the header "Refresh" button after the
 * source data is re-exported (the cache doesn't expire on a source refresh —
 * it's TTL-based, up to 6h stale). Keep this key list in sync with the keys
 * passed to withCache() by the getEmail* functions below.
 */
function clearEmailCache() {
  const keys = ['emailFilterOptions:v2', 'emailStatsInputYesterday'];
  // The client only ever requests 8 periods (see loadEmailBreakdownTable).
  ['daily', 'weekly', 'monthly'].forEach(g => keys.push('emailBreakdown:v3:' + g + ':8'));
  CacheService.getScriptCache().removeAll(keys);
  return true;
}

/** Data for the Email tab. Memoized for the life of a single execution so the
 * five getEmail* computations below share ONE sheet read instead of each
 * re-reading the whole sheet (the main cold-cache slowdown). Apps Script gives
 * every request a fresh runtime, so this never serves stale data across calls. */
let __emailRowsMemo = null;
function getEmailData() {
  if (!__emailRowsMemo) __emailRowsMemo = getData(EMAIL_SHEET_NAME);
  return __emailRowsMemo;
}

/**
 * Everything the Email tab needs in one payload, so the client makes a single
 * google.script.run call instead of ~5. Each call pays ~1-3s of Apps Script
 * bridge latency regardless of how little it computes, so collapsing them is
 * the big win. Composes the already-cached getters below, so it stays cheap
 * and honors the same cache — clearEmailCache() invalidates all of it.
 */
function getEmailTabData() {
  return {
    filterOptions: getEmailFilterOptions(),
    statsInput: getEmailStatsInputYesterday(),
    breakdowns: {
      daily: getEmailBreakdown('daily', 8),
      weekly: getEmailBreakdown('weekly', 8),
      monthly: getEmailBreakdown('monthly', 8),
    },
  };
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

/** Monday of the Mon–Sun week containing `date`. */
function mondayOf(date) {
  const d = new Date(date);
  const daysSinceMonday = (d.getDay() + 6) % 7; // Mon=0 ... Sun=6
  d.setDate(d.getDate() - daysSinceMonday);
  return d;
}

/** Last `days` days ending yesterday, most recent first. */
function buildDailyBuckets(days, timezone) {
  const buckets = [];
  const cursor = new Date();
  cursor.setDate(cursor.getDate() - 1); // start from yesterday
  for (let i = 0; i < days; i++) {
    const d = new Date(cursor);
    d.setDate(d.getDate() - i);
    buckets.push({
      key: Utilities.formatDate(d, timezone, 'yyyy-MM-dd'),
      label: Utilities.formatDate(d, timezone, 'EEE, dd MMM'),
    });
  }
  return buckets;
}

/** Last `weeks` complete Mon–Sun weeks, most recent first. Skips a partial current week. */
function buildWeeklyBuckets(weeks, timezone) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  const recentMonday = mondayOf(yesterday);
  if (yesterday.getDay() !== 0) recentMonday.setDate(recentMonday.getDate() - 7); // this week isn't over yet

  const buckets = [];
  for (let i = 0; i < weeks; i++) {
    const start = new Date(recentMonday);
    start.setDate(start.getDate() - 7 * i);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);

    buckets.push({
      key: Utilities.formatDate(start, timezone, 'yyyy-MM-dd'),
      label: `${Utilities.formatDate(start, timezone, 'dd MMM')} - ${Utilities.formatDate(end, timezone, 'dd MMM')}`,
    });
  }
  return buckets;
}

/** First day of the calendar month containing `date`. */
function startOfMonth(date) {
  const d = new Date(date);
  d.setDate(1);
  return d;
}

function isLastDayOfMonth(date) {
  const next = new Date(date);
  next.setDate(next.getDate() + 1);
  return next.getMonth() !== date.getMonth();
}

/** Last `months` complete calendar months, most recent first. Skips a partial current month. */
function buildMonthlyBuckets(months, timezone) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  const recentMonthStart = startOfMonth(yesterday);
  if (!isLastDayOfMonth(yesterday)) recentMonthStart.setMonth(recentMonthStart.getMonth() - 1);

  const buckets = [];
  for (let i = 0; i < months; i++) {
    const start = new Date(recentMonthStart);
    start.setMonth(start.getMonth() - i);
    buckets.push({
      key: Utilities.formatDate(start, timezone, 'yyyy-MM'),
      label: Utilities.formatDate(start, timezone, 'MMM yyyy'),
    });
  }
  return buckets;
}

/**
 * Buckets getEmailData() rows by date (server-side, respecting the script's
 * timezone) but does NOT collapse department/role — those stay on each row
 * so Email.html can filter by them client-side without another server round
 * trip. Also returns typeOrder/categoryOrderByType so the client doesn't
 * need to re-derive the sheet's report ordering itself. Shape:
 *   {
 *     dates: [{key, label}],
 *     typeOrder: [...],
 *     categoryOrderByType: { [type]: [...] },
 *     rows: [{ bucketKey, type, category, department, role, count }],
 *   }
 */
function aggregateEmailBreakdown(buckets, bucketKeyOf) {
  const bucketKeys = buckets.map(b => b.key);
  const bucketKeySet = new Set(bucketKeys);

  const leafTotals = {}; // JSON-stringified [bucketKey,type,category,department,role] -> count
  const typeTotals = {}; // type -> count, for ordering
  const categoryTotalsByType = {}; // type -> category -> count, for ordering

  getEmailData().forEach(row => {
    const bucketKey = bucketKeyOf(new Date(row.email_date));
    if (!bucketKeySet.has(bucketKey)) return;

    const type = row.email_type || 'Unknown';
    const category = row.email_category || 'Unspecified';
    const department = row.department || '';
    const role = row.email_sender_role || '';
    const count = Number(row.email_count || 0);

    const leafKey = JSON.stringify([bucketKey, type, category, department, role]);
    leafTotals[leafKey] = (leafTotals[leafKey] || 0) + count;

    typeTotals[type] = (typeTotals[type] || 0) + count;
    if (!categoryTotalsByType[type]) categoryTotalsByType[type] = {};
    categoryTotalsByType[type][category] = (categoryTotalsByType[type][category] || 0) + count;
  });

  const rows = Object.keys(leafTotals).map(leafKey => {
    const [bucketKey, type, category, department, role] = JSON.parse(leafKey);
    return { bucketKey, type, category, department, role, count: leafTotals[leafKey] };
  });

  const preferredTypeOrder = ['Inbound', 'Outbound', 'Draft'];
  const typeOrder = [
    ...preferredTypeOrder.filter(t => typeTotals[t] !== undefined),
    ...Object.keys(typeTotals).filter(t => !preferredTypeOrder.includes(t)).sort(),
  ];

  // Matches the category order from the source Sheet's report. Any category
  // not listed here (new/unexpected value) still shows up, sorted by volume,
  // after the known ones — so nothing silently disappears.
  const preferredCategoryOrder = {
    Inbound: ['New', 'Reply From Customer', 'Follow Up Email', 'Automated Reply', 'No-Reply Email', 'Undeliverable Email Notification'],
    Outbound: ['New', 'Reply To Customer', 'Follow Up Email', 'Email Verification'],
  };

  const categoryOrderByType = {};
  typeOrder.forEach(type => {
    const allCategoryNames = Object.keys(categoryTotalsByType[type] || {});
    const knownCategoryNames = (preferredCategoryOrder[type] || []).filter(c => allCategoryNames.includes(c));
    const otherCategoryNames = allCategoryNames
      .filter(c => !knownCategoryNames.includes(c))
      .sort((a, b) => categoryTotalsByType[type][b] - categoryTotalsByType[type][a]);
    categoryOrderByType[type] = [...knownCategoryNames, ...otherCategoryNames];
  });

  return { dates: buckets, typeOrder, categoryOrderByType, rows };
}

/**
 * Email volume breakdown for the Email tab's table. granularity is 'daily'
 * (last `periods` days), 'weekly' (last `periods` complete Mon–Sun weeks),
 * or 'monthly' (last `periods` complete calendar months).
 */
function getEmailBreakdown(granularity, periods) {
  const count = periods || 8;

  return withCache(`emailBreakdown:v3:${granularity}:${count}`, EMAIL_STATS_CACHE_TTL, () => {
    const timezone = Session.getScriptTimeZone();

    if (granularity === 'weekly') {
      const buckets = buildWeeklyBuckets(count, timezone);
      return aggregateEmailBreakdown(buckets, date => Utilities.formatDate(mondayOf(date), timezone, 'yyyy-MM-dd'));
    }

    if (granularity === 'monthly') {
      const buckets = buildMonthlyBuckets(count, timezone);
      return aggregateEmailBreakdown(buckets, date => Utilities.formatDate(date, timezone, 'yyyy-MM'));
    }

    const buckets = buildDailyBuckets(count, timezone);
    return aggregateEmailBreakdown(buckets, date => Utilities.formatDate(date, timezone, 'yyyy-MM-dd'));
  });
}

function testGetData() {
  const data = getEmailData();
  Logger.log(data);
}
