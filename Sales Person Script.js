const SALESPERSON_SHEET_ID = '1A8PG6TvtqMXj6hLK70xmkeUq_Sho-VF-cOSQugTuGIs';
const SALESPERSON_SHEET_NAME = 'SalesPerson Extract';

function normalizeSalesPersonHeader_(header) {
  return String(header || '')
    .replace(/\u00A0/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseSalesPersonRowDate_(row) {
  const year = Number(row.order_year);
  const month = Number(row.order_month);
  const day = Number(row.order_day);

  if (!year || !month || !day) return null;

  const date = new Date(year, month - 1, day);
  return isNaN(date.getTime()) ? null : date;
}

function parseInputDate_(value) {
  if (!value) return null;

  const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );
}

function filterSalesPersonRows_(
  rows,
  location,
  salesperson,
  l1Category,
  fromDate,
  toDate
) {
  const selectedLocation = String(location || '').trim();
  const selectedSalesperson = String(salesperson || '').trim();
  const selectedL1 = String(l1Category || '').trim();

  const from = parseInputDate_(fromDate);
  const to = parseInputDate_(toDate);

  if (to) {
    to.setHours(23, 59, 59, 999);
  }

  return rows.filter(row => {
    const rowLocation = String(row.retail_location || '').trim();
    const rowSalesperson = String(row.retail_staff_name || '').trim();
    const rowL1 = String(row.l1_product_category || '').trim();

    if (selectedLocation && rowLocation !== selectedLocation) return false;
    if (selectedSalesperson && rowSalesperson !== selectedSalesperson) return false;
    if (selectedL1 && rowL1 !== selectedL1) return false;

    if (from || to) {
      const rowDate = parseSalesPersonRowDate_(row);
      if (!rowDate) return false;

      if (from && rowDate < from) return false;
      if (to && rowDate > to) return false;
    }

    return true;
  });
}

function getSalesPersonRawData() {
  try {
    const sheet = SpreadsheetApp
      .openById(SALESPERSON_SHEET_ID)
      .getSheetByName(SALESPERSON_SHEET_NAME);

    if (!sheet) {
      throw new Error(`Sheet "${SALESPERSON_SHEET_NAME}" not found`);
    }

    const values = sheet.getDataRange().getValues();

    if (values.length === 0) {
      return [];
    }

    const headers = values[0].map(normalizeSalesPersonHeader_);

    return values.slice(1)
      .filter(row => row.some(cell => cell !== '' && cell !== null))
      .map(row => {
        const obj = {};

        headers.forEach((header, index) => {
          if (header) {
            obj[header] = row[index];
          }
        });

        return obj;
      });
  } catch (err) {
    Logger.log('Error fetching SalesPerson data: ' + err.message);
    throw err;
  }
}

function getSalesPersonFilterOptions() {
  const rows = getSalesPersonRawData();

  const locations = [...new Set(
    rows
      .map(row => String(row.retail_location ?? '').trim())
      .filter(value => value !== '')
  )].sort((a, b) => a.localeCompare(b));

  const salespeople = [...new Set(
    rows
      .map(row => String(row.retail_staff_name || '').trim())
      .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b));

  const l1Categories = [...new Set(
    rows
      .map(row => String(row.l1_product_category || '').trim())
      .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b));

  const dates = rows
    .map(parseSalesPersonRowDate_)
    .filter(date => date && !isNaN(date.getTime()))
    .sort((a, b) => a - b);

  const timeZone = Session.getScriptTimeZone();

  const minDate = dates.length
    ? Utilities.formatDate(dates[0], timeZone, 'yyyy-MM-dd')
    : '';

  const maxDate = dates.length
    ? Utilities.formatDate(dates[dates.length - 1], timeZone, 'yyyy-MM-dd')
    : '';

  return {
    locations,
    salespeople,
    l1Categories,
    minDate,
    maxDate
  };
}

function getSalesPersonMetrics(
  location = '',
  salesperson = '',
  l1Category = '',
  fromDate = '',
  toDate = ''
) {
  const rows = getSalesPersonRawData();

  const filtered = filterSalesPersonRows_(
    rows,
    location,
    salesperson,
    l1Category,
    fromDate,
    toDate
  );

  let totalSales = 0;
  let totalUnits = 0;
  let transactions = 0;

  filtered.forEach(row => {
    totalSales += Number(row.fulfilled_nmv || 0);
    totalUnits += Number(row.fulfilled_quantity || 0);
    transactions += 1;
  });

  const avgTransaction = transactions > 0
    ? totalSales / transactions
    : 0;

  return {
    totalSales,
    totalUnits,
    transactions,
    avgTransaction
  };
}

function getSalesPersonPerformance(
  location = '',
  salesperson = '',
  l1Category = '',
  fromDate = '',
  toDate = ''
) {
  const rows = getSalesPersonRawData();

  const filtered = filterSalesPersonRows_(
    rows,
    location,
    salesperson,
    l1Category,
    fromDate,
    toDate
  );

  const personMetrics = {};

  filtered.forEach(row => {
    const person = String(row.retail_staff_name || 'Unknown').trim() || 'Unknown';
    const rowLocation = String(row.retail_location || '').trim();

    if (!personMetrics[person]) {
      personMetrics[person] = {
        sales: 0,
        units: 0,
        transactions: 0,
        locations: new Set()
      };
    }

    personMetrics[person].sales += Number(row.fulfilled_nmv || 0);
    personMetrics[person].units += Number(row.fulfilled_quantity || 0);
    personMetrics[person].transactions += 1;

    if (rowLocation) {
      personMetrics[person].locations.add(rowLocation);
    }
  });

  return Object.keys(personMetrics)
    .map(person => ({
      name: person,
      sales: personMetrics[person].sales,
      units: personMetrics[person].units,
      transactions: personMetrics[person].transactions,
      location: [...personMetrics[person].locations].join(', ')
    }))
    .sort((a, b) => b.sales - a.sales);
}

function getCategoryAnalysis(
  location = '',
  salesperson = '',
  l1Category = '',
  fromDate = '',
  toDate = ''
) {
  const rows = getSalesPersonRawData();

  const filtered = filterSalesPersonRows_(
    rows,
    location,
    salesperson,
    l1Category,
    fromDate,
    toDate
  );

  const categories = {};

  filtered.forEach(row => {
    const l1 = String(row.l1_product_category || 'Unknown').trim() || 'Unknown';
    const l2 = String(row.l2_product_category || 'Unknown').trim() || 'Unknown';
    const key = `${l1}|${l2}`;

    if (!categories[key]) {
      categories[key] = {
        l1,
        l2,
        sales: 0,
        units: 0,
        transactions: 0
      };
    }

    categories[key].sales += Number(row.fulfilled_nmv || 0);
    categories[key].units += Number(row.fulfilled_quantity || 0);
    categories[key].transactions += 1;
  });

  return Object.values(categories)
    .sort((a, b) => b.sales - a.sales);
}

function debugSalesPersonHeadersAndLocations() {
  const sheet = SpreadsheetApp
    .openById(SALESPERSON_SHEET_ID)
    .getSheetByName(SALESPERSON_SHEET_NAME);

  if (!sheet) {
    throw new Error(`Sheet "${SALESPERSON_SHEET_NAME}" not found`);
  }

  const values = sheet.getDataRange().getValues();
  const rawHeaders = values.length ? values[0] : [];
  const normalizedHeaders = rawHeaders.map(normalizeSalesPersonHeader_);
  const rows = getSalesPersonRawData();

  const locations = [...new Set(
    rows
      .map(row => String(row.retail_location ?? '').trim())
      .filter(Boolean)
  )];

  Logger.log(JSON.stringify({
    rawHeaders,
    normalizedHeaders,
    locationCount: locations.length,
    sampleLocations: locations.slice(0, 20)
  }, null, 2));
}
