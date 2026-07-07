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
  return rows
    .filter(row => !row.every((cell, i) => cell === headers[i])) // drop stray duplicate header rows
    .map(row =>
      headers.reduce((record, header, i) => {
        record[header] = row[i];
        return record;
      }, {})
    );
}

/**
 * Logs the first n records (default 5) from the given sheet, one per line,
 * for a quick sanity check in the Apps Script execution log.
 */
function printHead(sheetName = EMAIL_SHEET_NAME, n = 5) {
  const data = getData(sheetName).slice(0, n);
  data.forEach((record, i) => Logger.log(`Row ${i + 1}: ${JSON.stringify(record)}`));
}
