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
 * Sums getEmailData() rows into the given buckets, broken down by email_type
 * then email_category. Types/categories are discovered from the data (not
 * hardcoded) so new values in the sheet show up automatically. Shape:
 *   { dates: [{key, label}], totals: [...], types: [{type, totals, categories: [{category, totals}]}] }
 */
function aggregateEmailBreakdown(buckets, bucketKeyOf) {
  const bucketKeys = buckets.map(b => b.key);
  const bucketKeySet = new Set(bucketKeys);

  const totalsByBucket = {};
  bucketKeys.forEach(k => { totalsByBucket[k] = 0; });

  const typeBuckets = {}; // type -> { totalsByBucket, categories: { category -> totalsByBucket } }

  getEmailData().forEach(row => {
    const bucketKey = bucketKeyOf(new Date(row.email_date));
    if (!bucketKeySet.has(bucketKey)) return;

    const type = row.email_type || 'Unknown';
    const category = row.email_category || 'Unspecified';
    const count = Number(row.email_count || 0);

    totalsByBucket[bucketKey] += count;

    if (!typeBuckets[type]) typeBuckets[type] = { totalsByBucket: {}, categories: {} };
    typeBuckets[type].totalsByBucket[bucketKey] = (typeBuckets[type].totalsByBucket[bucketKey] || 0) + count;

    if (!typeBuckets[type].categories[category]) typeBuckets[type].categories[category] = {};
    typeBuckets[type].categories[category][bucketKey] =
      (typeBuckets[type].categories[category][bucketKey] || 0) + count;
  });

  const preferredTypeOrder = ['Inbound', 'Outbound', 'Draft'];
  const types = [
    ...preferredTypeOrder.filter(t => typeBuckets[t]),
    ...Object.keys(typeBuckets).filter(t => !preferredTypeOrder.includes(t)).sort(),
  ];

  // Matches the category order from the source Sheet's report. Any category
  // not listed here (new/unexpected value) still shows up, sorted by volume,
  // after the known ones — so nothing silently disappears.
  const preferredCategoryOrder = {
    Inbound: ['New', 'Reply From Customer', 'Follow Up Email', 'Automated Reply', 'No-Reply Email', 'Undeliverable Email Notification'],
    Outbound: ['New', 'Reply To Customer', 'Follow Up Email', 'Email Verification'],
  };

  const sumAcrossBuckets = obj => bucketKeys.reduce((s, k) => s + (obj[k] || 0), 0);

  const typeRows = types.map(type => {
    const bucket = typeBuckets[type];
    const allCategoryNames = Object.keys(bucket.categories);
    const knownCategoryNames = (preferredCategoryOrder[type] || []).filter(c => allCategoryNames.includes(c));
    const otherCategoryNames = allCategoryNames
      .filter(c => !knownCategoryNames.includes(c))
      .sort((a, b) => sumAcrossBuckets(bucket.categories[b]) - sumAcrossBuckets(bucket.categories[a]));
    const categoryNames = [...knownCategoryNames, ...otherCategoryNames];

    return {
      type,
      totals: bucketKeys.map(k => bucket.totalsByBucket[k] || 0),
      categories: categoryNames.map(category => ({
        category,
        totals: bucketKeys.map(k => bucket.categories[category][k] || 0),
      })),
    };
  });

  return {
    dates: buckets,
    totals: bucketKeys.map(k => totalsByBucket[k]),
    types: typeRows,
  };
}

/**
 * Email volume breakdown for the Email tab's table. granularity is 'daily'
 * (last `periods` days), 'weekly' (last `periods` complete Mon–Sun weeks),
 * or 'monthly' (last `periods` complete calendar months).
 */
function getEmailBreakdown(granularity, periods) {
  const count = periods || 8;

  return withCache(`emailBreakdown:v2:${granularity}:${count}`, EMAIL_STATS_CACHE_TTL, () => {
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
