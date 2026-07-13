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

// Retail Extract Data
const EXTRACT_SHEET_ID = '1A8PG6TvtqMXj6hLK70xmkeUq_Sho-VF-cOSQugTuGIs';
const EXTRACT_SHEET_NAME = 'Extract 1';

/**
 * Fetches all rows from the Extract 1 sheet in the external spreadsheet.
 */
function getRetailData() {
  try {
    const sheet = SpreadsheetApp.openById(EXTRACT_SHEET_ID).getSheetByName(EXTRACT_SHEET_NAME);
    if (!sheet) {
      throw new Error(`Sheet "${EXTRACT_SHEET_NAME}" not found`);
    }

    const range = sheet.getDataRange();
    const values = range.getValues();
    const headers = values[0];

    // Convert to array of objects
    const rows = values.slice(1).map(row => {
      const obj = {};
      headers.forEach((header, index) => {
        obj[header] = row[index];
      });
      return obj;
    });

    return rows;
  } catch (err) {
    Logger.log('Error fetching Extract data: ' + err.message);
    throw err;
  }
}
