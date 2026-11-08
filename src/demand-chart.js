/**
 * Demand chart in 10_demand-yearly: one column (bar) chart, X axis = year, one series per demand forecast
 * (DEMAND_FORECAST_COLUMNS). Built by applyDesignScheme() (so also after Sync), idempotent.
 *
 * Interaction: a checkbox per forecast (column I). Unchecking a forecast hides it in the chart
 * (Sheets charts cannot toggle a series by clicking the legend, so the chart data are formulas that return #N/A
 * for unchecked forecasts). Checkbox states survive a rebuild.
 *
 * Layout (all to the right of the data A:G, never inside the hash range A1:G29):
 *   I1 title, I2 hint, I4:J4 header, I5:J(4+n) checkbox + forecast name;
 *   L1 header (year + forecast names), L2:L29 one row per year (formulas), aligned with the data rows; the chart covers the chart data.
 * Nothing is written below the last data row: _readYearlyTable reads up to getLastRow(), and an extra row would add an empty year.
 * The checkbox cells are left out of the tab's warning protection, so clicking them shows no warning.
 */
const DEMAND_CHART_CTRL_COL = 9;   // I: checkboxes, J: forecast names
const DEMAND_CHART_DATA_COL = 12;  // L: chart data (under the chart)
const DEMAND_CHART_HEADER_ROW = 4;
const DEMAND_CHART_MAX_FORECASTS = 20;
const DEMAND_CHART_WIDTH = 900;
const DEMAND_CHART_HEIGHT = 450;

function buildDemandChart(ss) {
  ss = ss || SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(SHEET_DEMAND_INPUT);
  if (!sheet || sheet.getLastRow() < 2) return;

  // Forecasts that exist in this tab (by header name), in DEMAND_FORECAST_COLUMNS order.
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function(h) { return String(h).trim(); });
  var yearCol = headers.indexOf('year');
  if (yearCol < 0) return;
  var forecasts = Object.keys(DEMAND_FORECAST_COLUMNS)
    .map(function(name) { return {name: name, col: headers.indexOf(DEMAND_FORECAST_COLUMNS[name])}; })
    .filter(function(f) { return f.col >= 0 && f.col < DEMAND_CHART_CTRL_COL - 1; })
    .slice(0, DEMAND_CHART_MAX_FORECASTS);
  if (forecasts.length === 0) return;
  var firstDataRow = 2, nYears = sheet.getLastRow() - 1;
  if (DEMAND_CHART_HEADER_ROW + forecasts.length > sheet.getLastRow()) return; // controls must stay within the data rows

  // Room for the controls and chart data (adds columns only to the right of the table, nothing moves).
  var needCols = DEMAND_CHART_DATA_COL + forecasts.length;
  if (sheet.getMaxColumns() < needCols) sheet.insertColumnsAfter(sheet.getMaxColumns(), needCols - sheet.getMaxColumns());

  // Remember unchecked forecasts, then clear only the chart area (I:last column) and the old chart.
  var first = DEMAND_CHART_HEADER_ROW + 1;
  var unchecked = {};
  sheet.getRange(first, DEMAND_CHART_CTRL_COL, DEMAND_CHART_MAX_FORECASTS, 2).getValues().forEach(function(row) {
    if (row[1] !== '' && row[0] === false) unchecked[row[1]] = true;
  });
  sheet.getCharts().forEach(function(c) { sheet.removeChart(c); });
  var area = sheet.getRange(1, DEMAND_CHART_CTRL_COL, sheet.getLastRow(), sheet.getMaxColumns() - DEMAND_CHART_CTRL_COL + 1);
  area.removeCheckboxes();
  area.clear();

  // Controls.
  sheet.getRange(1, DEMAND_CHART_CTRL_COL).setValue('Demand forecasts chart (TWh)').setFontSize(12).setFontWeight('bold');
  sheet.getRange(2, DEMAND_CHART_CTRL_COL).setValue('Uncheck a forecast to hide it in the chart. Source: header notes in row 1. Columns L onward: chart data (formulas, do not edit).')
    .setFontColor('#666666');
  sheet.getRange(DEMAND_CHART_HEADER_ROW, DEMAND_CHART_CTRL_COL, 1, 2).setValues([['show', 'forecast']])
    .setFontWeight('bold').setBackground('#eeeeee');
  sheet.getRange(first, DEMAND_CHART_CTRL_COL, forecasts.length, 2)
    .setValues(forecasts.map(function(f) { return [!unchecked[f.name], f.name]; }));
  var checkboxRange = sheet.getRange(first, DEMAND_CHART_CTRL_COL, forecasts.length, 1);
  checkboxRange.insertCheckboxes();

  // Chart data: year + one formula column per forecast (#N/A when unchecked).
  var dataCol = DEMAND_CHART_DATA_COL, hdrRow = 1;
  var ctrlLetter = _columnLetter(DEMAND_CHART_CTRL_COL), yearLetter = _columnLetter(yearCol + 1);
  sheet.getRange(hdrRow, dataCol, 1, forecasts.length + 1).setValues([['year'].concat(forecasts.map(function(f) { return f.name; }))])
    .setFontWeight('bold').setBackground('#eeeeee');
  var formulas = [];
  for (var i = 0; i < nYears; i++) {
    var srcRow = firstDataRow + i;
    var row = ['=' + yearLetter + srcRow];
    forecasts.forEach(function(f, k) {
      row.push('=IF($' + ctrlLetter + '$' + (first + k) + ',' + _columnLetter(f.col + 1) + srcRow + ',NA())');
    });
    formulas.push(row);
  }
  sheet.getRange(hdrRow + 1, dataCol, nYears, forecasts.length + 1).setFormulas(formulas).setFontColor('#666666');
  sheet.getRange(hdrRow + 1, dataCol, nYears, 1).setNumberFormat('0');
  sheet.getRange(hdrRow + 1, dataCol + 1, nYears, forecasts.length).setNumberFormat('0.0');

  sheet.insertChart(sheet.newChart()
    .setChartType(Charts.ChartType.COLUMN)
    .addRange(sheet.getRange(hdrRow, dataCol, nYears + 1, forecasts.length + 1))
    .setNumHeaders(1)
    .setOption('useFirstColumnAsDomain', true)
    .setOption('title', 'Electricity demand forecasts (TWh)')
    .setOption('hAxis.title', 'year')
    .setOption('vAxis.title', 'TWh')
    .setOption('vAxis.format', '#,##0')
    .setOption('legend.position', 'bottom')
    .setOption('width', DEMAND_CHART_WIDTH)
    .setOption('height', DEMAND_CHART_HEIGHT)
    .setPosition(1, dataCol, 0, 0)
    .build());

  // Clicking a checkbox must not trigger the tab's warning protection (set by applyDesignScheme).
  sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function(p) {
    if (String(p.getDescription()).indexOf(DESIGN_PROTECTION_TAG) === 0) p.setUnprotectedRanges([checkboxRange]);
  });
}
