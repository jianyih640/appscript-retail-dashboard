const SALESPERSON_SHEET_ID = '1A8PG6TvtqMXj6hLK70xmkeUq_Sho-VF-cOSQugTuGIs';
const SALESPERSON_SHEET_NAME = 'SalesPerson Extract';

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

function getCategoryAnalysis(location = '', salesperson = '', fromDate = '', toDate = '') {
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

  const categories = {};
  filtered.forEach(row => {
    const l1 = row.L1_product_category || 'Unknown';
    const l2 = row.L2_product_category || 'Unknown';
    const key = l1 + '|' + l2;

    if (!categories[key]) {
      categories[key] = { l1, l2, sales: 0, units: 0, transactions: 0 };
    }
    categories[key].sales += Number(row.fulfilled_nmv || 0);
    categories[key].units += Number(row.fulfilled_quantity || 0);
    categories[key].transactions += 1;
  });

  return Object.keys(categories)
    .map(key => categories[key])
    .sort((a, b) => b.sales - a.sales);
}
