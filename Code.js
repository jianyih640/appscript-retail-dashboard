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
 * Construct date from order_year, order_month, order_day columns.
 */
function constructDate(row) {
  const year = Number(row.order_year || 0);
  const month = Number(row.order_month || 1) - 1; // JS months are 0-indexed
  const day = Number(row.order_day || 1);
  return new Date(year, month, day);
}

/**
 * Get unique retail locations for filter.
 */
function getRetailFilterOptions() {
  const rows = getRetailRawData();
  const locations = [...new Set(rows.map(r => r.retail_location).filter(Boolean))].sort();

  // Get min/max dates
  const dates = rows.map(r => constructDate(r)).filter(d => !isNaN(d.getTime()));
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
      const rowDate = constructDate(r);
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

  // Aggregate by L1_product_category
  const l1Totals = {};
  filtered.forEach(row => {
    const l1 = String(row.L1_product_category || '').trim() || '(No Category)';
    if (!l1Totals[l1]) {
      l1Totals[l1] = { units: 0, revenue: 0 };
    }
    l1Totals[l1].units += Number(row.quantity || 0);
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
  try {
    const rows = getRetailRawData();
    Logger.log('getRetailTotals called with location="' + location + '", fromDate="' + fromDate + '", toDate="' + toDate + '"');
    Logger.log('Total rows to process: ' + rows.length);

    const filtered = rows.filter(r => {
      if (location && r.retail_location !== location) return false;

      if (fromDate || toDate) {
        const rowDate = constructDate(r);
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

    Logger.log('Filtered rows after location/date filter: ' + filtered.length);

    let totalUnits = 0;
    let totalRevenue = 0;
    filtered.forEach(row => {
      totalUnits += Number(row.quantity || 0);
      totalRevenue += Number(row.revenue || 0);
    });

    Logger.log('Final totals - Units: ' + totalUnits + ', Revenue: ' + totalRevenue);
    return { units: totalUnits, revenue: totalRevenue };
  } catch (err) {
    Logger.log('ERROR in getRetailTotals: ' + err.message);
    return { units: 0, revenue: 0 };
  }
}

function getRetailData() {
  return getRetailRawData();
}

// Sales Person Performance Dashboard
const SALESPERSON_SHEET_ID = '1A8PG6TvtqMXj6hLK70xmkeUq_Sho-VF-cOSQugTuGIs';
const SALESPERSON_SHEET_NAME = 'Sheet4'; // gid=1184088470

function getSalesPersonRawData() {
  try {
    const sheet = SpreadsheetApp.openById(SALESPERSON_SHEET_ID).getSheetByName(SALESPERSON_SHEET_NAME);
    if (!sheet) {
      throw new Error(`Sheet "${SALESPERSON_SHEET_NAME}" not found`);
    }

    const range = sheet.getDataRange();
    const values = range.getValues();
    const headers = values[0];

    const rows = values.slice(1).map(row => {
      const obj = {};
      headers.forEach((header, index) => {
        obj[header] = row[index];
      });
      return obj;
    });

    return rows;
  } catch (err) {
    Logger.log('Error fetching SalesPerson data: ' + err.message);
    throw err;
  }
}

function getSalesPersonFilterOptions() {
  const rows = getSalesPersonRawData();
  const locations = [...new Set(rows.map(r => r.retail_location).filter(Boolean))].sort();
  const salespeople = [...new Set(rows.map(r => r.retail_staff_name).filter(Boolean))].sort();

  const dates = rows.map(r => {
    const month = r.effective_month;
    if (!month) return null;
    // Parse effective_month (format: YYYY-MM)
    const [year, monthStr] = String(month).split('-');
    if (!year || !monthStr) return null;
    return new Date(parseInt(year), parseInt(monthStr) - 1, 1);
  }).filter(d => d && !isNaN(d.getTime()));
  dates.sort((a, b) => a - b);

  const minDate = dates.length > 0 ? Utilities.formatDate(dates[0], Session.getScriptTimeZone(), 'yyyy-MM-dd') : '';
  const maxDate = dates.length > 0 ? Utilities.formatDate(dates[dates.length - 1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : '';

  return { locations, salespeople, minDate, maxDate };
}

function getSalesPersonMetrics(location = '', salesperson = '', fromDate = '', toDate = '') {
  const rows = getSalesPersonRawData();

  const filtered = rows.filter(r => {
    if (location && r.retail_location !== location) return false;
    if (salesperson && r.retail_staff_name !== salesperson) return false;

    if (fromDate || toDate) {
      const month = r.effective_month;
      const [year, monthStr] = String(month).split('-');
      const rowDate = new Date(parseInt(year), parseInt(monthStr) - 1, 1);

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

  let totalSales = 0;
  let totalUnits = 0;
  let transactions = 0;

  filtered.forEach(row => {
    totalSales += Number(row.fulfilled_nmv || 0);
    totalUnits += Number(row.fulfilled_quantity || 0);
    transactions += 1;
  });

  const avgTransaction = transactions > 0 ? totalSales / transactions : 0;

  return { totalSales, totalUnits, transactions, avgTransaction };
}

function getSalesPersonPerformance(location = '', salesperson = '', fromDate = '', toDate = '') {
  const rows = getSalesPersonRawData();

  const filtered = rows.filter(r => {
    if (location && r.retail_location !== location) return false;
    if (salesperson && r.retail_staff_name !== salesperson) return false;

    if (fromDate || toDate) {
      const month = r.effective_month;
      const [year, monthStr] = String(month).split('-');
      const rowDate = new Date(parseInt(year), parseInt(monthStr) - 1, 1);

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

  const personMetrics = {};
  filtered.forEach(row => {
    const person = row.retail_staff_name || 'Unknown';
    if (!personMetrics[person]) {
      personMetrics[person] = { sales: 0, units: 0, transactions: 0, location: row.retail_location };
    }
    personMetrics[person].sales += Number(row.fulfilled_nmv || 0);
    personMetrics[person].units += Number(row.fulfilled_quantity || 0);
    personMetrics[person].transactions += 1;
  });

  return Object.keys(personMetrics)
    .map(person => ({
      name: person,
      sales: personMetrics[person].sales,
      units: personMetrics[person].units,
      transactions: personMetrics[person].transactions,
      location: personMetrics[person].location,
    }))
    .sort((a, b) => b.sales - a.sales);
}

/**
 * Get daily trend for quantity and revenue, filtered by location and date range.
 */
function testExtractData() {
  try {
    const rows = getRetailRawData();
    Logger.log('Total rows: ' + rows.length);

    if (rows.length === 0) {
      Logger.log('ERROR: No rows found');
      return;
    }

    const firstRow = rows[0];
    Logger.log('Columns: ' + JSON.stringify(Object.keys(firstRow)));
    Logger.log('First row: ' + JSON.stringify(firstRow));

    // Test date construction
    const testDate = constructDate(firstRow);
    Logger.log('Constructed date from first row: ' + testDate.toString());
    Logger.log('Year: ' + firstRow.order_year + ', Month: ' + firstRow.order_month + ', Day: ' + firstRow.order_day);

    // Test totals calculation
    Logger.log('Testing getRetailTotals...');
    const testRows = rows.slice(0, 5);
    Logger.log('First 5 rows quantity values: ' + testRows.map(r => r.quantity).join(', '));
    Logger.log('First 5 rows revenue values: ' + testRows.map(r => r.revenue).join(', '));

    const totals = getRetailTotals('', '', '');
    Logger.log('Total units (all, no filter): ' + totals.units);
    Logger.log('Total revenue (all, no filter): ' + totals.revenue);
  } catch (err) {
    Logger.log('ERROR: ' + err.message + ' at ' + err.stack);
  }
}

function getRetailTrend(location = '', fromDate = '', toDate = '') {
  const rows = getRetailRawData();
  const timezone = Session.getScriptTimeZone();

  const filtered = rows.filter(r => {
    if (location && r.retail_location !== location) return false;

    if (fromDate || toDate) {
      const rowDate = constructDate(r);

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

  // Aggregate by date
  const dailyTotals = {};
  filtered.forEach(row => {
    const rowDate = constructDate(row);
    const dateStr = Utilities.formatDate(rowDate, timezone, 'yyyy-MM-dd');
    if (!dailyTotals[dateStr]) {
      dailyTotals[dateStr] = { quantity: 0, revenue: 0 };
    }
    dailyTotals[dateStr].quantity += Number(row.quantity || 0);
    dailyTotals[dateStr].revenue += Number(row.revenue || 0);
  });

  const dates = Object.keys(dailyTotals).sort();
  return {
    dates,
    quantities: dates.map(d => dailyTotals[d].quantity),
    revenues: dates.map(d => dailyTotals[d].revenue),
  };
}
