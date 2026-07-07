function doGet() {
  const template = HtmlService.createTemplateFromFile('Index');
  // Inline the Email tab's data straight into the page so it renders with zero
  // google.script.run round trips (each of those costs ~1-3s of bridge latency).
  // Index.html reads this via <?!= emailTabData ?>. See getEmailTabData().
  template.emailTabData = emailTabDataJson_();
  return template
    .evaluate()
    .setTitle('PRISM+ CSO Performance Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

/**
 * Email tab data as a JS-literal string safe to inject into a <script> tag.
 * Returns the literal 'null' on any failure so a data error degrades to the
 * client's fetch-and-show-error path instead of breaking the whole page.
 */
function emailTabDataJson_() {
  try {
    // Escape '<' so a stray '</script>' in the data can't break out of the tag.
    return JSON.stringify(getEmailTabData()).replace(/</g, '\\u003c');
  } catch (err) {
    return 'null';
  }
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
