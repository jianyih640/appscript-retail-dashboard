const EXTRACT_SHEET_ID = '1A8PG6TvtqMXj6hLK70xmkeUq_Sho-VF-cOSQugTuGIs';
const EXTRACT_SHEET_NAME = 'Extract 1';

function getRetailRawData() {
  try {
    const sheet = SpreadsheetApp.openById(EXTRACT_SHEET_ID).getSheetByName(EXTRACT_SHEET_NAME);
    if (!sheet) {
      throw new Error(`Sheet "${EXTRACT_SHEET_NAME}" not found`);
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
    Logger.log('Error fetching Extract data: ' + err.message);
    throw err;
  }
}

function getRetailFilterOptions() {
  const rows = getRetailRawData();
  const locations = [...new Set(rows.map(r => r.retail_location).filter(Boolean))].sort();

  const dates = rows.map(r => {
    const year = Number(r.order_year || 0);
    const month = Number(r.order_month || 1) - 1;
    const day = Number(r.order_day || 1);
    return new Date(year, month, day);
  }).filter(d => !isNaN(d.getTime()));
  dates.sort((a, b) => a - b);

  const minDate = dates.length > 0 ? Utilities.formatDate(dates[0], Session.getScriptTimeZone(), 'yyyy-MM-dd') : '';
  const maxDate = dates.length > 0 ? Utilities.formatDate(dates[dates.length - 1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : '';

  return { locations, minDate, maxDate };
}

function getRetailSummary(location = '', fromDate = '', toDate = '') {
  const rows = getRetailRawData();

  const filtered = rows.filter(r => {
    if (location && r.retail_location !== location) return false;

    if (fromDate || toDate) {
      const year = Number(r.order_year || 0);
      const month = Number(r.order_month || 1) - 1;
      const day = Number(r.order_day || 1);
      const rowDate = new Date(year, month, day);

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

function getRetailTotals(location = '', fromDate = '', toDate = '') {
  try {
    const rows = getRetailRawData();
    Logger.log('getRetailTotals called with location="' + location + '", fromDate="' + fromDate + '", toDate="' + toDate + '"');
    Logger.log('Total rows to process: ' + rows.length);

    const filtered = rows.filter(r => {
      if (location && r.retail_location !== location) return false;

      if (fromDate || toDate) {
        const year = Number(r.order_year || 0);
        const month = Number(r.order_month || 1) - 1;
        const day = Number(r.order_day || 1);
        const rowDate = new Date(year, month, day);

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

function getRetailTrend(location = '', fromDate = '', toDate = '') {
  const rows = getRetailRawData();
  const timezone = Session.getScriptTimeZone();

  const filtered = rows.filter(r => {
    if (location && r.retail_location !== location) return false;

    if (fromDate || toDate) {
      const year = Number(r.order_year || 0);
      const month = Number(r.order_month || 1) - 1;
      const day = Number(r.order_day || 1);
      const rowDate = new Date(year, month, day);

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

  const dailyTotals = {};
  filtered.forEach(row => {
    const year = Number(r.order_year || 0);
    const month = Number(r.order_month || 1) - 1;
    const day = Number(r.order_day || 1);
    const rowDate = new Date(year, month, day);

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
