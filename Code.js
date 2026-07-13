function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('PRISM+ Retail Dashboard')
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
function getRetailRawData() {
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
 * Get unique retail locations for filter.
 */
function getRetailFilterOptions() {
  const rows = getRetailRawData();
  const locations = [...new Set(rows.map(r => r.retail_location).filter(Boolean))].sort();

  // Get min/max dates
  const dates = rows.map(r => new Date(r.order_date)).filter(d => !isNaN(d));
  dates.sort((a, b) => a - b);

  const minDate = dates.length > 0 ? Utilities.formatDate(dates[0], Session.getScriptTimeZone(), 'yyyy-MM-dd') : '';
  const maxDate = dates.length > 0 ? Utilities.formatDate(dates[dates.length - 1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : '';

  return { locations, minDate, maxDate };
}

/**
 * Get L1 summary with units and revenue, filtered by location and date range.
 */
function getRetailSummary(location = '', fromDate = '', toDate = '') {
  const rows = getRetailRawData();
  const timezone = Session.getScriptTimeZone();

  const filtered = rows.filter(r => {
    if (location && r.retail_location !== location) return false;

    if (fromDate || toDate) {
      const rowDate = new Date(r.order_date);
      if (fromDate) {
        const from = new Date(fromDate);
        if (rowDate < from) return false;
      }
      if (toDate) {
        const to = new Date(toDate);
        to.setHours(23, 59, 59, 999);
        if (rowDate > to) return false;
      }
    }
    return true;
  });

  // Aggregate by L1
  const l1Totals = {};
  filtered.forEach(row => {
    const l1 = String(row.L1 || '').trim() || '(No Category)';
    if (!l1Totals[l1]) {
      l1Totals[l1] = { units: 0, revenue: 0 };
    }
    l1Totals[l1].units += Number(row.units || 0);
    l1Totals[l1].revenue += Number(row.revenue || 0);
  });

  return Object.keys(l1Totals)
    .sort()
    .map(l1 => ({
      l1,
      units: l1Totals[l1].units,
      revenue: l1Totals[l1].revenue,
    }));
}

/**
 * Get total revenue and units for the summary cards.
 */
function getRetailTotals(location = '', fromDate = '', toDate = '') {
  const rows = getRetailRawData();

  const filtered = rows.filter(r => {
    if (location && r.retail_location !== location) return false;

    if (fromDate || toDate) {
      const rowDate = new Date(r.order_date);
      if (fromDate) {
        const from = new Date(fromDate);
        if (rowDate < from) return false;
      }
      if (toDate) {
        const to = new Date(toDate);
        to.setHours(23, 59, 59, 999);
        if (rowDate > to) return false;
      }
    }
    return true;
  });

  let totalUnits = 0;
  let totalRevenue = 0;
  filtered.forEach(row => {
    totalUnits += Number(row.units || 0);
    totalRevenue += Number(row.revenue || 0);
  });

  return { units: totalUnits, revenue: totalRevenue };
}

function getRetailData() {
  return getRetailRawData();
}
