const SHEET_NAME = 'raw_email';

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
 * Pulls all rows from the target sheet and returns them as an array of
 * objects keyed by the header row (row 1).
 */
function getData() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error(`No sheet found named "${SHEET_NAME}"`);
  const values = sheet.getDataRange().getValues();

  const [headers, ...rows] = values;
  return rows.map(row =>
    headers.reduce((record, header, i) => {
      record[header] = row[i];
      return record;
    }, {})
  );
}

function testGetData() {
  const data = getData();
  Logger.log(data);
}

/**
 * Logs the first n records (default 5) from getData(), one per line,
 * for a quick sanity check in the Apps Script execution log.
 */
function printHead(n = 5) {
  const data = getData().slice(0, n);
  data.forEach((record, i) => Logger.log(`Row ${i + 1}: ${JSON.stringify(record)}`));
}
