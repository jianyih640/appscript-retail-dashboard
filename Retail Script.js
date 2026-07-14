/**
 * Pulls all rows from the given sheet and returns them as an array of
 * objects keyed by the header row (row 1).
 */
function getData(sheetName) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) throw new Error(`No sheet found named "${sheetName}"`);

  const values = sheet.getDataRange().getValues();
  if (!values || values.length < 2) return [];

  const headers = values[0].map(normalizeHeader_);

  return values
    .slice(1)
    .filter(row => !isBlankRow_(row))
    .filter(row => !isDuplicateHeaderRow_(row, headers))
    .map(row => rowToObject_(headers, row));
}

/**
 * Logs the first n records from the given sheet.
 */
function printHead(sheetName = EXTRACT_SHEET_NAME, n = 5) {
  const data = getData(sheetName).slice(0, n);
  data.forEach((record, i) => Logger.log(`Row ${i + 1}: ${JSON.stringify(record)}`));
}


// ============================================================
// RETAIL EXTRACT CONFIG
// ============================================================

const EXTRACT_SHEET_ID = '1A8PG6TvtqMXj6hLK70xmkeUq_Sho-VF-cOSQugTuGIs';
const EXTRACT_SHEET_NAME = 'Extract 1';

const REQUIRED_RETAIL_HEADERS = [
  'order_year',
  'order_month',
  'order_day',
  'retail_location',
  'L1_product_category',
  'revenue',
  'quantity'
];


// ============================================================
// RETAIL HELPERS
// ============================================================

function normalizeHeader_(value) {
  return String(value == null ? '' : value)
    .replace(/^\uFEFF/, '')
    .trim();
}

function isBlankRow_(row) {
  return row.every(cell => cell === '' || cell === null);
}

function isDuplicateHeaderRow_(row, headers) {
  return headers.every((header, i) => normalizeHeader_(row[i]) === header);
}

function rowToObject_(headers, row) {
  const obj = {};
  headers.forEach((header, index) => {
    if (header) obj[header] = row[index];
  });
  return obj;
}

/**
 * Safely converts numbers from either numeric cells or formatted text
 * such as "$1,234.50", "1,234", or "(123.45)".
 */
function toNumber_(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }

  if (value === null || value === undefined || value === '') return 0;

  let text = String(value).trim();
  if (!text) return 0;

  const isNegativeBracket = /^\(.*\)$/.test(text);

  text = text
    .replace(/[,$\s]/g, '')
    .replace(/[()]/g, '');

  const number = Number(text);
  if (!Number.isFinite(number)) return 0;

  return isNegativeBracket ? -number : number;
}

/**
 * Builds a local Date from extract year/month/day columns.
 * Returns null for invalid or missing date parts.
 */
function constructDate(row) {
  const year = Math.trunc(toNumber_(row.order_year));
  const month = Math.trunc(toNumber_(row.order_month));
  const day = Math.trunc(toNumber_(row.order_day));

  if (
    year < 1900 ||
    month < 1 || month > 12 ||
    day < 1 || day > 31
  ) {
    return null;
  }

  const date = new Date(year, month - 1, day);

  // Prevent JS from silently rolling invalid dates, e.g. 2026-02-31.
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
}

/**
 * Parses an HTML date input string (yyyy-MM-dd) as a local date.
 * This avoids UTC timezone shifting from new Date("yyyy-MM-dd").
 */
function parseInputDate_(dateString, endOfDay) {
  if (!dateString) return null;

  const parts = String(dateString).split('-').map(Number);
  if (parts.length !== 3 || parts.some(v => !Number.isFinite(v))) return null;

  const date = new Date(parts[0], parts[1] - 1, parts[2]);

  if (endOfDay) {
    date.setHours(23, 59, 59, 999);
  } else {
    date.setHours(0, 0, 0, 0);
  }

  return date;
}

function rowMatchesRetailFilters_(row, location, fromDate, toDate) {
  const rowLocation = String(row.retail_location == null ? '' : row.retail_location).trim();
  const selectedLocation = String(location == null ? '' : location).trim();

  if (selectedLocation && rowLocation !== selectedLocation) return false;

  if (fromDate || toDate) {
    const rowDate = constructDate(row);
    if (!rowDate) return false;

    const from = parseInputDate_(fromDate, false);
    const to = parseInputDate_(toDate, true);

    if (from && rowDate < from) return false;
    if (to && rowDate > to) return false;
  }

  return true;
}

function validateRetailHeaders_(headers) {
  const missing = REQUIRED_RETAIL_HEADERS.filter(header => !headers.includes(header));

  if (missing.length > 0) {
    throw new Error(
      'Missing required Extract 1 column(s): ' +
      missing.join(', ') +
      '. Found columns: ' +
      headers.join(', ')
    );
  }
}


// ============================================================
// RETAIL RAW DATA
// ============================================================

/**
 * Fetches all usable rows from the Extract 1 sheet.
 */
function getRetailRawData() {
  try {
    const spreadsheet = SpreadsheetApp.openById(EXTRACT_SHEET_ID);
    const sheet = spreadsheet.getSheetByName(EXTRACT_SHEET_NAME);

    if (!sheet) {
      throw new Error(`Sheet "${EXTRACT_SHEET_NAME}" not found`);
    }

    const values = sheet.getDataRange().getValues();

    if (!values || values.length === 0) {
      throw new Error(`Sheet "${EXTRACT_SHEET_NAME}" is empty`);
    }

    const headers = values[0].map(normalizeHeader_);
    validateRetailHeaders_(headers);

    const rows = values
      .slice(1)
      .filter(row => !isBlankRow_(row))
      .filter(row => !isDuplicateHeaderRow_(row, headers))
      .map(row => rowToObject_(headers, row));

    Logger.log(`getRetailRawData: ${rows.length} usable rows loaded`);

    return rows;
  } catch (err) {
    Logger.log('Error fetching Extract data: ' + err.message);
    throw err;
  }
}


// ============================================================
// RETAIL FILTER OPTIONS
// ============================================================

/**
 * Gets unique retail locations and the extract's min/max valid dates.
 */
function getRetailFilterOptions() {
  const rows = getRetailRawData();
  const timezone = Session.getScriptTimeZone();

  const locations = [
    ...new Set(
      rows
        .map(r => String(r.retail_location == null ? '' : r.retail_location).trim())
        .filter(Boolean)
    )
  ].sort();

  const dates = rows
    .map(constructDate)
    .filter(date => date && !isNaN(date.getTime()))
    .sort((a, b) => a - b);

  const minDate = dates.length
    ? Utilities.formatDate(dates[0], timezone, 'yyyy-MM-dd')
    : '';

  const maxDate = dates.length
    ? Utilities.formatDate(dates[dates.length - 1], timezone, 'yyyy-MM-dd')
    : '';

  return {
    locations,
    minDate,
    maxDate,
    rowCount: rows.length
  };
}


// ============================================================
// RETAIL SUMMARY
// ============================================================

/**
 * Gets L1 summary with units and revenue.
 */
function getRetailSummary(location = '', fromDate = '', toDate = '') {
  const rows = getRetailRawData();

  const filtered = rows.filter(row =>
    rowMatchesRetailFilters_(row, location, fromDate, toDate)
  );

  const l1Totals = {};

  filtered.forEach(row => {
    const l1 = String(row.L1_product_category == null ? '' : row.L1_product_category).trim()
      || '(No Category)';

    if (!l1Totals[l1]) {
      l1Totals[l1] = {
        units: 0,
        revenue: 0
      };
    }

    l1Totals[l1].units += toNumber_(row.quantity);
    l1Totals[l1].revenue += toNumber_(row.revenue);
  });

  return Object.keys(l1Totals)
    .sort()
    .map(l1 => ({
      l1,
      units: l1Totals[l1].units,
      revenue: l1Totals[l1].revenue
    }));
}


// ============================================================
// RETAIL TOTALS
// ============================================================

/**
 * Gets total revenue and total units for summary cards.
 */
function getRetailTotals(location = '', fromDate = '', toDate = '') {
  try {
    const rows = getRetailRawData();

    const filtered = rows.filter(row =>
      rowMatchesRetailFilters_(row, location, fromDate, toDate)
    );

    let totalUnits = 0;
    let totalRevenue = 0;

    filtered.forEach(row => {
      totalUnits += toNumber_(row.quantity);
      totalRevenue += toNumber_(row.revenue);
    });

    Logger.log(
      `getRetailTotals: totalRows=${rows.length}, filteredRows=${filtered.length}, ` +
      `units=${totalUnits}, revenue=${totalRevenue}`
    );

    return {
      units: totalUnits,
      revenue: totalRevenue,
      filteredRows: filtered.length
    };
  } catch (err) {
    Logger.log('ERROR in getRetailTotals: ' + err.message);
    throw err; // Let the frontend failure handler show the real error.
  }
}


// ============================================================
// RETAIL TREND
// ============================================================

/**
 * Gets daily quantity and revenue trend.
 */
function getRetailTrend(location = '', fromDate = '', toDate = '') {
  const rows = getRetailRawData();
  const timezone = Session.getScriptTimeZone();

  const filtered = rows.filter(row =>
    rowMatchesRetailFilters_(row, location, fromDate, toDate)
  );

  const dailyTotals = {};

  filtered.forEach(row => {
    const rowDate = constructDate(row);
    if (!rowDate) return;

    const dateStr = Utilities.formatDate(rowDate, timezone, 'yyyy-MM-dd');

    if (!dailyTotals[dateStr]) {
      dailyTotals[dateStr] = {
        quantity: 0,
        revenue: 0
      };
    }

    dailyTotals[dateStr].quantity += toNumber_(row.quantity);
    dailyTotals[dateStr].revenue += toNumber_(row.revenue);
  });

  const dates = Object.keys(dailyTotals).sort();

  return {
    dates,
    quantities: dates.map(date => dailyTotals[date].quantity),
    revenues: dates.map(date => dailyTotals[date].revenue)
  };
}


// ============================================================
// COMPATIBILITY / TEST FUNCTIONS
// ============================================================

function getRetailData() {
  return getRetailRawData();
}

/**
 * Run this manually from Apps Script to verify the extract.
 */
function testExtractData() {
  try {
    const rows = getRetailRawData();

    Logger.log('Total usable rows: ' + rows.length);

    if (rows.length === 0) {
      Logger.log('ERROR: No usable rows found');
      return;
    }

    const firstRow = rows[0];
    const testDate = constructDate(firstRow);

    Logger.log('Columns: ' + JSON.stringify(Object.keys(firstRow)));
    Logger.log('First row: ' + JSON.stringify(firstRow));
    Logger.log('Constructed date: ' + (testDate ? testDate.toString() : 'INVALID DATE'));

    Logger.log(
      'First 5 quantity values: ' +
      rows.slice(0, 5).map(r => `${r.quantity} => ${toNumber_(r.quantity)}`).join(' | ')
    );

    Logger.log(
      'First 5 revenue values: ' +
      rows.slice(0, 5).map(r => `${r.revenue} => ${toNumber_(r.revenue)}`).join(' | ')
    );

    const totals = getRetailTotals('', '', '');

    Logger.log('Total units (all): ' + totals.units);
    Logger.log('Total revenue (all): ' + totals.revenue);
    Logger.log('Filtered rows (all): ' + totals.filteredRows);

  } catch (err) {
    Logger.log('ERROR: ' + err.message);
    Logger.log(err.stack || '');
    throw err;
  }
}