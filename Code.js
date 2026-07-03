const EMAIL_SHEET_NAME = 'raw_email';

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('PRISM+ CSO Performance Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

/** Lets Index.html pull in other .html files via <?!= include('Name') ?>. */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Pulls all rows from the given sheet and returns them as an array of
 * objects keyed by the header row (row 1).
 */
function getData(sheetName) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) throw new Error(`No sheet found named "${sheetName}"`);
  const values = sheet.getDataRange().getValues();

  const [headers, ...rows] = values;
  return rows.map(row =>
    headers.reduce((record, header, i) => {
      record[header] = row[i];
      return record;
    }, {})
  );
}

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

/**
 * Logs the first n records (default 5) from the given sheet, one per line,
 * for a quick sanity check in the Apps Script execution log.
 */
function printHead(sheetName = EMAIL_SHEET_NAME, n = 5) {
  const data = getData(sheetName).slice(0, n);
  data.forEach((record, i) => Logger.log(`Row ${i + 1}: ${JSON.stringify(record)}`));
}
