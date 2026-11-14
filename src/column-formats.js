/**
 * Number formats and unit notes for the output tabs 21/22/23 and the keyframes table in 30_scenarios-input
 * (31_scenarios-yearly has its own version in year-state.js).
 * - Formats are chosen per column by header name: thousands separator, plus one decimal only when the column has
 *   fractional values and no value reaches COLUMN_FORMAT_MAX_DECIMAL_MAGNITUDE.
 * - Units are shown as a note ("Unit: ...") on the header cell. The header text is never changed, because code finds columns by header name.
 * Tabs whose units are already written in the sheet (20, 21, 13: unit column; 10, 11, 12: unit in the header) get no notes.
 */
const COLUMN_FORMAT_DECIMAL_THRESHOLD = 0.05;
const COLUMN_FORMAT_MAX_DECIMAL_MAGNITUDE = 1000;

/** '#,##0.0' for small fractional columns, '#,##0' otherwise, null when the column holds no numbers. */
function _columnNumberFormat(columnValues) {
  var hasNumber = false, hasFraction = false, maxMagnitude = 0;
  columnValues.forEach(function(v) {
    if (typeof v !== 'number') return;
    hasNumber = true;
    if (Math.abs(v) > maxMagnitude) maxMagnitude = Math.abs(v);
    if (Math.abs(v - Math.round(v)) >= COLUMN_FORMAT_DECIMAL_THRESHOLD) hasFraction = true;
  });
  if (!hasNumber) return null;
  return (hasFraction && maxMagnitude < COLUMN_FORMAT_MAX_DECIMAL_MAGNITUDE) ? '#,##0.0' : '#,##0';
}

function _unitMap(groups) {
  var units = {};
  Object.keys(groups).forEach(function(unit) { groups[unit].forEach(function(name) { units[name] = unit; }); });
  return units;
}

/**
 * Formats the columns of the table whose header is in headerRow (data below it, down to the last row of the sheet) by header name.
 * spec: {skip: [...], plain: [...], percent: [...], integer: [...], date: [...], units: {header: unit}}
 *   skip = left as is; plain = '0'; percent = '0.0%'; integer = '0'; date = 'd/m/yyyy'; every other column gets the thousands format above.
 * Only the columns that get a format are written: reading the formats of the whole table and writing them back turned
 * "automatic" formats into an empty custom format (""), which hides the value (seen in the date columns, 14.11.2026).
 */
function formatTableByHeaders(sheetName, headerRow, spec) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(sheetName);
  if (!sheet) return;
  var rowCount = sheet.getMaxRows() - headerRow;
  var colCount = sheet.getLastColumn();
  if (rowCount < 1 || colCount < 1) return;
  var headerRange = sheet.getRange(headerRow, 1, 1, colCount);
  var headers = headerRange.getValues()[0];
  var body = sheet.getRange(headerRow + 1, 1, rowCount, colCount);
  var values = body.getValues();
  var notes = headerRange.getNotes();
  headers.forEach(function(header, c) {
    if (header === '') return;
    if (spec.units && spec.units[header]) notes[0][c] = 'Unit: ' + spec.units[header];
    if ((spec.skip || []).indexOf(header) >= 0) return;
    var format;
    if ((spec.date || []).indexOf(header) >= 0) format = 'd/m/yyyy';
    else if ((spec.plain || []).indexOf(header) >= 0 || (spec.integer || []).indexOf(header) >= 0) format = '0';
    else if ((spec.percent || []).indexOf(header) >= 0) format = '0.0%';
    else format = _columnNumberFormat(values.map(function(row) { return row[c]; }));
    if (!format) return;
    sheet.getRange(headerRow + 1, c + 1, rowCount, 1).setNumberFormat(format);
  });
  headerRange.setNotes(notes);
}

// ---- 23_year-hourly (values are energy per hour, MWh) ----
const HOURLY_FORMAT_SPEC = {
  date: ['date'],
  integer: ['hourOfDay', 'hourOfYear'],
  percent: ['solarCapacityFactor', 'windCapacityFactor'],
  units: _unitMap({
    'MWh (per hour)': ['demand', 'nuclearGeneration', 'wasteToEnergyGeneration', 'hydrogenUsage', 'hydrogenCharge', 'windGeneration', 'storageUsage',
      'v2gUsage', 'mustRun', 'gasUsage', 'solarUsage', 'windUsage', 'storageSolarCharge', 'storageGasCharge', 'storageDischarge', 'v2gDischarge',
      'curtailedEnergy', 'netDemand', 'missingEnergy', 'dfsUsed', 'hydrogenImported', 'solarToV2g'],
    'MWh (state at end of hour)': ['storageStateEnd'],
    'hour of day': ['hourOfDay'],
    'hour of year': ['hourOfYear']
  })
};
function formatHourlyOutput() { formatTableByHeaders(SHEET_HOURLY_PREDICTED, 1, HOURLY_FORMAT_SPEC); }

// ---- 22_year-daily (totals in MWh, peaks in MW). Fields not listed get a format but no unit note. ----
const DAILY_FORMAT_SPEC = {
  date: ['date'],
  integer: ['dayOfYear', 'hourOfMaxDemand', 'hourOfMinDemand', 'hourOfMaxFixedOverGen', 'hourOfMaxNetDemand'],
  units: _unitMap({
    'MWh (daily total)': ['totalDemand', 'solarGen', 'windGeneration', 'nuclearGeneration', 'wasteToEnergyGeneration', 'totalFixedOverGen',
      'totalNetDemand', 'fossileGen', 'gasGen', 'dfsUsed', 'solarUsage', 'windUsage', 'mustRun', 'gasUsage', 'hydrogenUsage', 'hydrogenCharge',
      'hydrogenImported', 'storageDischarge', 'v2gDischarge', 'renewableConsumption', 'solarInToEnergy', 'storageUsage', 'v2gUsage',
      'totalCurtailed', 'missingEnergy'],
    'MWh (state)': ['storageStateStart', 'storageStateEnd', 'v2gStateEnd', 'hydrogenStorage'],
    'MW (daily peak)': ['maxDemand', 'maxFixedOverGen', 'maxNetDemand', 'maxGasGen', 'maxGasPlusHydrogen', 'maxHydrogenUsage', 'maxStorageGen'],
    'MW (daily minimum)': ['minDemand'],
    'MW (daily average)': ['avgDemand', 'avgNetDemand'],
    'day of year': ['dayOfYear']
  })
};
function formatDailyOutput() { formatTableByHeaders(SHEET_DAILY_PREDICTED, 1, DAILY_FORMAT_SPEC); }

// ---- 30_scenarios-input: keyframes table (header in KEYFRAMES_HEADER_ROW) ----
const KEYFRAMES_FORMAT_SPEC = {
  skip: ['name'],
  plain: ['year'],
  percent: ['pvShareResidential', 'pvShareCommercial', 'pvShareUtility', 'pvShareDualUse'],
  units: _unitMap({
    'MW': ['solarCapacity', 'windCapacity', 'nuclearCapacity', 'wasteToEnergyCapacity', 'hydrogenImportCapacity', 'hydrogenProductionCapacity'],
    'MWh': ['storageEnergy', 'v2gEnergy'],
    'hours per year': ['dfsHoursPerYear'],
    'TBD': ['dfsReductionPerHour'],
    'share of PV capacity (fraction, shown as percent)': ['pvShareResidential', 'pvShareCommercial', 'pvShareUtility', 'pvShareDualUse'],
    'year': ['year']
  })
};
function formatKeyframesTab() { formatTableByHeaders(SHEET_SCENARIO_KEYFRAMES, KEYFRAMES_HEADER_ROW, KEYFRAMES_FORMAT_SPEC); }

// ---- 21_year-summary: name | units | value (value format follows the unit column) ----
function formatSummaryOutput() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_SUMMARY);
  if (!sheet) return;
  var firstRow = 3, rowCount = sheet.getLastRow() - firstRow + 1;
  if (rowCount < 1) return;
  var range = sheet.getRange(firstRow, 1, rowCount, 3);
  var data = range.getValues();
  var valueRange = sheet.getRange(firstRow, 3, rowCount, 1);
  // Cell by cell, only where a format is chosen (writing back the read formats can turn "automatic" into an empty format).
  data.forEach(function(row, i) {
    var name = row[0], unit = row[1], value = row[2];
    if (typeof value !== 'number') return;
    var format = null;
    if (name === 'renewableShare') format = '0.0%';
    else if (unit === 'MW' || unit === 'MWh') format = (Math.abs(value - Math.round(value)) >= COLUMN_FORMAT_DECIMAL_THRESHOLD && Math.abs(value) < COLUMN_FORMAT_MAX_DECIMAL_MAGNITUDE) ? '#,##0.0' : '#,##0';
    else if (unit === 'BCM') format = '#,##0.00';
    if (format) valueRange.getCell(i + 1, 1).setNumberFormat(format);
  });
}
