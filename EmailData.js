const EMAIL_SHEET_NAME = 'raw_email';

/** Data for the Email tab. Only sheet wired up so far. */
function getEmailData() {
  return getData(EMAIL_SHEET_NAME);
}

/**
 * Email volume for yesterday (script timezone), broken down by email_type.
 * Returned as one object so the dashboard can fetch it in a single
 * google.script.run round trip instead of one per card.
 */
function getEmailStatsYesterday() {
  const timezone = Session.getScriptTimeZone();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = Utilities.formatDate(yesterday, timezone, 'yyyy-MM-dd');

  const stats = { date: yesterdayStr, total: 0, inbound: 0, outbound: 0, draft: 0 };

  getEmailData().forEach(row => {
    const rowDateStr = Utilities.formatDate(new Date(row.email_date), timezone, 'yyyy-MM-dd');
    if (rowDateStr !== yesterdayStr) return;

    const count = Number(row.email_count || 0);
    stats.total += count;

    const type = String(row.email_type || '').toLowerCase();
    if (type === 'inbound') stats.inbound += count;
    else if (type === 'outbound') stats.outbound += count;
    else if (type === 'draft') stats.draft += count;
  });

  return stats;
}

function testGetData() {
  const data = getEmailData();
  Logger.log(data);
}
