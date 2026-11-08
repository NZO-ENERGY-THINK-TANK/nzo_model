const SHEET_REF_YEAR_HOURLY = '12_raw-data-hourly'
// Demand forecast names (20_year-input 'demand-forecast') -> column header in 10_demand-yearly (data/yearly_demand.csv)
const DEMAND_FORECAST_COLUMNS = {
  'Noga23 conservative': 'noga23_conservative_twh',
  'Noga23 BAU': 'noga23_bau_twh',
  'Noga26 low': 'noga26_low_twh',
  'Noga26 medium': 'noga26_medium_twh',
  'Noga26 high': 'noga26_high_twh',
  'Noga26 extreme': 'noga26_extreme_twh'
};

// Former forecast names (before 8.11.2026) still found in 20_year-input and in the scenario settings table: read as the new name.
const DEMAND_FORECAST_RENAMED = {
  'Noga conservative': 'Noga23 conservative',
  'Noga BAU': 'Noga23 BAU'
};

/** Current forecast name for a name read from the sheet (maps former names, trims spaces). */
function demandForecastName(name) {
  var n = String(name === undefined || name === null ? '' : name).trim();
  return DEMAND_FORECAST_RENAMED.hasOwnProperty(n) ? DEMAND_FORECAST_RENAMED[n] : n;
}

// Data source per column of 10_demand-yearly, shown as a note (tooltip) on the header cell by applyDesignScheme().
const NOGA26_SOURCE = 'Noga, "Electricity demand forecast for Israel 2026-2050" (Aug 2026). ' +
  'Total national demand incl. PA/East Jerusalem, EVs, data centers and extreme events. ' +
  '2023-2025: actuals (fig. 1). 2030-2045: table 16 (rounded to whole TWh). 2050: fig. 18. ' +
  'Other years: geometric interpolation within each 5-year segment (not from the report).';
const DEMAND_FORECAST_SOURCES = {
  'noga23_conservative_twh': 'Source: Noga 2023 forecast, conservative scenario (external sheet, tab agg_years, hourly data summed per year).',
  'noga23_bau_twh': 'Source: Noga 2023 forecast, BAU scenario (external sheet, tab agg_years, hourly data summed per year).',
  'noga26_low_twh': 'Source: low scenario. ' + NOGA26_SOURCE,
  'noga26_medium_twh': 'Source: medium/conservative scenario (recommended by Noga for planning). ' + NOGA26_SOURCE,
  'noga26_high_twh': 'Source: high scenario. ' + NOGA26_SOURCE,
  'noga26_extreme_twh': 'Source: extreme scenario. ' + NOGA26_SOURCE
};

/**
 * Data Aggregator: Fetches and consolidates all necessary simulation inputs.
 * Combines static parameters, hourly profiles, and demand forecasts into a single context object.
 * @return {Object} The complete simulation context (in_data).
 */
function getInputData() {
  var params = getParameters();
  // 13_tech-params: costs and the technology parameters of the simulation. Predict Year uses the default set.
  var costsDb = getCostsDb();
  update(params, techParamsForYear(costsDb, params.currentYear));
  update(params, internalParameters(params));
  var hoursGen = _getHoursGeneration();
  // Reference-year constants are computed from the hourly data, not read from 20_year-input.
  update(params, referenceYearParameters(hoursGen));
  var futureForecast = futureDemandForecast();
  return {
    hoursGen,
    futureForecast,
    forecastCache: {},
    costsDb,
    // Merge strategy: Update static parameters with dynamic values derived from the forecast
    parameters: update(params, forecastParameters(params, futureForecast))
  };
};


/**
 * Reference-year (2023) constants, computed from the hourly data (single source for Predict Year and scenario runs).
 * Installed capacity = annual generation / effective hours per year (SOLAR_/WIND_EFFECTIVE_HOURS_PER_YEAR in config.js).
 * @param {Array<Object>} hoursGen - Output of _getHoursGeneration().
 * @return {Object} solarKwToKwhYearly, windKwToKwhYearly, solarCapacityRefYear, windCapacityRefYear, totalEnergyDemandYearlyRefYear
 */
function referenceYearParameters(hoursGen) {
  var solar = 0, wind = 0, total = 0;
  hoursGen.forEach(function(h) {
    solar += h.solarGen;
    wind += h.windGeneration;
    total += h.totalGen;
  });
  return {
    solarKwToKwhYearly: SOLAR_EFFECTIVE_HOURS_PER_YEAR,
    windKwToKwhYearly: WIND_EFFECTIVE_HOURS_PER_YEAR,
    solarCapacityRefYear: solar / SOLAR_EFFECTIVE_HOURS_PER_YEAR,
    windCapacityRefYear: wind / WIND_EFFECTIVE_HOURS_PER_YEAR,
    totalEnergyDemandYearlyRefYear: total
  };
}

/**
 * Private Helper: Parses raw hourly data into structured objects.
 * Transforms array indices (e.g., row[6]) into named properties (e.g., solarGen).
 * * @return {Array<Object>} A list of 8760 hourly data objects.
 * @private
 */
function _getHoursGeneration() {
  return _readRefYearHoursData().map(row => {
    return {
      // Date Parsing: JavaScript months are 0-indexed (Jan=0), so we subtract 1.
      'date': new Date(row[2], row[1] - 1, row[0]),
      // Normalize hour to 0-23 format using modulo arithmetic
      'hourOfDay': (row[4] - 1) % 24,
      'hourOfYear': row[4],
      // Mapping hardcoded column indices to semantic names
      'totalGen': row[5],
      'solarGen': row[6],
      'windGeneration': row[8]
    }
  });
}

/**
 * Low-level Data Access: Reads the raw reference year hourly data (8760 rows).
 * Performs a single batch read for performance, minimizing slow API calls.
 * @private
 */
function _readRefYearHoursData() {
  const sheet = getSheet(SHEET_REF_YEAR_HOURLY)
  // Calculate dimensions dynamically to read only existing data
  var lastRow = sheet.getLastRow();
  var lastCol=sheet.getLastColumn();
 
  // PERFORMANCE: Load the entire dataset into memory at once (2D Array).
  var dataRange = sheet.getRange(2, 1, lastRow-1,lastCol);
  var allValues = dataRange.getValues();

  // Column Projection: the sheet is loaded from data/hourly_demand23.csv (14 columns, header row 1):
  // day,month,year,time,hour_of_year,total_generation_mw,must_run_mw,solar_mw,gas_mw,fossil_mw,gas_share,wind_mw,...
  // Output row: [day, month, year, time, hourOfYear, totalGen, solarGen, fossilGen, windGen]
  if (String(sheet.getRange(1, 1).getValue()).trim() !== 'day') {
    throw new Error(SHEET_REF_YEAR_HOURLY + ' is not in the data layout (A1 must be "day"). Load data/hourly_demand23.csv.');
  }
  return allValues.map(val=> [
      val[0],
      val[1],
      val[2],
      String(val[3]),
      val[4],
      val[5],
      val[7],
      val[9],
      val[11]
  ])
}

/**
 * Reads a yearly table (header in row 1, loaded from a CSV in data/) into { year: { column: value } }.
 * Columns are located by header name, so their order does not matter.
 * @private
 */
function _readYearlyTable(sheetName, requiredColumns) {
  var sheet = getSheet(sheetName);
  var values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  var headers = values.shift();
  var idx = {};
  ['year'].concat(requiredColumns).forEach(function(name) {
    idx[name] = headers.indexOf(name);
    if (idx[name] < 0) {
      throw new Error(sheetName + ' is missing column "' + name + '". Load the matching CSV from data/.');
    }
  });
  var table = {};
  values.forEach(function(row) {
    var entry = {};
    requiredColumns.forEach(function(name) { entry[name] = row[idx[name]]; });
    table[row[idx['year']]] = entry;
  });
  return table;
}

/**
 * Reads the long-term electricity demand forecast (2023-2050) from 10_demand-yearly (data/yearly_demand.csv)
 * and the must-run capacity from 11_must-run-yearly (data/must_run_yearly.csv).
 * The demand forecast is chosen by 20_year-input 'demand-forecast' and mapped by DEMAND_FORECAST_COLUMNS.
 * * @return {Object} A map structure: { Year: { demand (MWh), mustRun (MW) } }
 */
function futureDemandForecast(forecastName) {
  var scenario = forecastName;
  if (scenario === undefined) {
    // Predict Year: the forecast is chosen in 20_year-input.
    var scenarioRow = readParams().filter(function(row) { return row[0] === 'demand-forecast'; })[0];
    scenario = scenarioRow ? scenarioRow[2] : undefined;
  }
  scenario = demandForecastName(scenario);
  var demandColumn = DEMAND_FORECAST_COLUMNS[scenario];
  if (!demandColumn) {
    throw new Error("Unknown demand-forecast '" + scenario + "'. Expected one of: " + Object.keys(DEMAND_FORECAST_COLUMNS).join(', '));
  }
  var demand = _readYearlyTable(SHEET_DEMAND_INPUT, [demandColumn]);
  var mustRun = _readYearlyTable(SHEET_MUST_RUN_INPUT, ['must_run_mw']);

  var futureForecast = {};
  Object.keys(demand).forEach(function(year) {
    if (!(year in mustRun)) {
      throw new Error(SHEET_MUST_RUN_INPUT + ' has no row for year ' + year);
    }
    futureForecast[year] = { //by year
      // UNIT CONVERSION: Sheet Units (TWh) to Model Units (MWh).
      'demand': demand[year][demandColumn] * 1000000,
      'mustRun': mustRun[year]['must_run_mw']
    }
  });
  return futureForecast
};


/**
 * Forecast for one scenario (by the demand-forecast name in its settings). Read once per name and kept in in_data.forecastCache.
 */
function forecastForScenario(in_data, forecastName) {
  if (!in_data.forecastCache) in_data.forecastCache = {};
  if (!in_data.forecastCache[forecastName]) {
    in_data.forecastCache[forecastName] = futureDemandForecast(forecastName);
  }
  return in_data.forecastCache[forecastName];
}
