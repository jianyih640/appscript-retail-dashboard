const EMAIL_SHEET_NAME = 'raw_email';

/** Data for the Email tab. Only sheet wired up so far. */
function getEmailData() {
  return getData(EMAIL_SHEET_NAME);
}

/** Total email_count from raw_email rows dated yesterday (script timezone). */
function getEmailCountYesterday() {
  const timezone = Session.getScriptTimeZone();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = Utilities.formatDate(yesterday, timezone, 'yyyy-MM-dd');

  const count = getEmailData().reduce((total, row) => {
    const rowDateStr = Utilities.formatDate(new Date(row.email_date), timezone, 'yyyy-MM-dd');
    return rowDateStr === yesterdayStr ? total + Number(row.email_count || 0) : total;
  }, 0);

  return { date: yesterdayStr, count };
}

function testGetData() {
  const data = getEmailData();
  Logger.log(data);
}
