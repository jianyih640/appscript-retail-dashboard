const EXTRACT_SHEET_ID = '1A8PG6TvtqMXj6hLK70xmkeUq_Sho-VF-cOSQugTuGIs';
const EXTRACT_SHEET_NAME = 'Extract 1';

/**
 * Fetches all rows from the Extract 1 sheet in the external spreadsheet.
 */
function getExtractData() {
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

/**
 * Returns all extract data for the Retail tab.
 */
function getRetailData() {
  return getExtractData();
}
