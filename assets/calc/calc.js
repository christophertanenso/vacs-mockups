/* VACS calculators. Pure functions, no DOM. Spec: assets/calc/CALCULATOR-SPEC.md. Tests: tests/calc.test.js */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VACSCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HP_KW = 0.7457;
  var M3MIN_CFM = 35.3147;
  var BAR_PSI = 14.5038;
  var GRID_KG_PER_KWH = 0.402;
  var EXAMPLE_TARIFF = 0.2859;
  var STANDARD_KW = [2.2, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250];
  var STANDARD_RECEIVER_L = [100, 150, 200, 250, 270, 300, 500, 750, 1000, 1500, 2000, 3000, 5000];
  // Motor (nameplate) kW per m3/min at 8 bar g, from Jaguar's listed motor size and air delivery.
  var SP8 = { low: 4.6, typical: 5.2, high: 5.7 };
  // Jaguar Hi+ models VACS sells: max air delivery in m3/min at 6 and 8 bar (Jaguar export list, March 2018).
  var JAGUAR_HIPLUS = [
    { model: 'ZLS15Hi+', motorKw: 11, q6: 2.8, q8: 2.4 },
    { model: 'ZLS20Hi+', motorKw: 15, q6: 3.49, q8: 3.0 },
    { model: 'ZLS30Hi+', motorKw: 22, q6: 4.7, q8: 4.2 },
    { model: 'ZLS50Hi+', motorKw: 37, q6: 7.8, q8: 6.8 },
    { model: 'ZLS75Hi+', motorKw: 55, q6: 12.7, q8: 11.0 },
    { model: 'ZLS100Hi+', motorKw: 75, q6: 16.8, q8: 14.49 }
  ];
  // Receiver VACS pairs with each compressor size (VACS package pricing sheet, Feb 2019).
  var VACS_RECEIVER_BY_HP = [[10, 250], [40, 500], [75, 1000], [150, 1500]];
  var PCT_PER_BAR = 7;
  var GRANT_SHARE = 0.7;
  var GRANT_CAP = 30000;
  var EPS = 1e-9;

  function fail(msg) { throw new RangeError(msg); }
  function num(v, name, min, max) {
    if (typeof v !== 'number' || !isFinite(v)) fail(name + ' must be a number');
    if (min !== undefined && v < min) fail(name + ' must be at least ' + min);
    if (max !== undefined && v > max) fail(name + ' must be at most ' + max);
    return v;
  }
  function opt(v, dflt) { return v === undefined || v === null ? dflt : v; }
  function nextStandard(list, value) {
    for (var i = 0; i < list.length; i++) if (list[i] >= value - EPS) return list[i];
    return null;
  }
  function co2(kwh) { return kwh * GRID_KG_PER_KWH / 1000; }

  // ---- units ----
  function hpToKw(hp) { return hp * HP_KW; }
  function kwToHp(kw) { return kw / HP_KW; }
  function m3minToCfm(q) { return q * M3MIN_CFM; }
  function cfmToM3min(q) { return q / M3MIN_CFM; }
  function barToPsi(p) { return p * BAR_PSI; }

  // ---- 1. sizing ----
  function jaguarMatch(requiredM3min, dischargeBar) {
    if (dischargeBar > 8 + EPS) return null;
    var t = Math.max(0, (dischargeBar - 6) / 2); // 0 at 6 bar or below, 1 at 8 bar
    for (var i = 0; i < JAGUAR_HIPLUS.length; i++) {
      var m = JAGUAR_HIPLUS[i], q = m.q6 + (m.q8 - m.q6) * t;
      if (q >= requiredM3min - EPS) return { model: m.model, motorKw: m.motorKw, deliveryM3min: q };
    }
    return null;
  }
  function sizing(input) {
    var items = input && input.items;
    if (!Array.isArray(items) || items.length === 0) fail('Add at least one air user');
    var simultaneity = num(opt(input.simultaneityPct, 100), 'Simultaneity', 0, 100) / 100;
    var buffer = num(opt(input.bufferPct, 20), 'Buffer', 0, 200) / 100;
    var pointOfUseBar = num(input.pointOfUseBar, 'Pressure at the tool', 0.1, 40);
    var dropBar = num(opt(input.pressureDropBar, 1), 'Pressure drop', 0, 5);

    var sum = 0;
    items.forEach(function (it, i) {
      var label = 'Row ' + (i + 1) + ' ';
      sum += num(it.qty, label + 'quantity', 0) * num(it.flowLpm, label + 'air use', 0) * num(it.usePct, label + 'use', 0, 100) / 100;
    });
    var baseLpm = sum * simultaneity;
    var requiredLpm = baseLpm * (1 + buffer);
    var requiredM3min = requiredLpm / 1000;
    var dischargeBar = pointOfUseBar + dropBar;
    var corr = 1 + (PCT_PER_BAR / 100) * (dischargeBar - 8);
    var estimatedKw = requiredM3min * SP8.typical * corr;
    var suggestedKw = nextStandard(STANDARD_KW, estimatedKw);
    return {
      baseLpm: baseLpm,
      requiredLpm: requiredLpm,
      requiredM3min: requiredM3min,
      requiredCfm: m3minToCfm(requiredM3min),
      dischargeBar: dischargeBar,
      estimatedKw: estimatedKw,
      kwLow: requiredM3min * SP8.low * corr,
      kwHigh: requiredM3min * SP8.high * corr,
      suggestedKw: suggestedKw,
      suggestedHp: suggestedKw === null ? null : kwToHp(suggestedKw),
      jaguar: jaguarMatch(requiredM3min, dischargeBar)
    };
  }

  // ---- 2. running cost and VSD payback ----
  function runningCost(input) {
    var motorKw = num(input.motorKw, 'Motor size', 0.1);
    var eff = num(opt(input.motorEffPct, 92), 'Motor efficiency', 50, 100) / 100;
    var hoursPerDay = num(input.hoursPerDay, 'Hours per day', 0, 24);
    var daysPerYear = num(input.daysPerYear, 'Days per year', 0, 366);
    var L = num(input.demandPct, 'Average demand', 0, 100) / 100;
    var unload = num(opt(input.unloadPowerPct, 25), 'Unloaded power', 0, 100) / 100;
    var minSpeed = num(opt(input.vsdMinSpeedPct, 20), 'Minimum speed', 0, 100) / 100;
    var driveLoss = num(opt(input.vsdDriveLossPct, 3), 'Drive loss', 0, 20) / 100;
    var tariff = num(input.tariff, 'Electricity price', 0);
    var price = num(opt(input.newUnitPrice, 0), 'Quoted price', 0);

    var inputKw = motorKw / eff;
    var hours = hoursPerDay * daysPerYear;
    var fixedKwh = inputKw * (L + (1 - L) * unload) * hours;
    var vsdKwh = inputKw * Math.max(L, minSpeed) * (1 + driveLoss) * hours;
    var savedKwh = fixedKwh - vsdKwh;
    var savedCost = savedKwh * tariff;
    var grant = input.smeManufacturer ? Math.min(price * GRANT_SHARE, GRANT_CAP) : 0;
    var pays = savedCost > EPS;
    return {
      inputKw: inputKw,
      hours: hours,
      fixed: { kwh: fixedKwh, cost: fixedKwh * tariff, co2Tonnes: co2(fixedKwh) },
      vsd: { kwh: vsdKwh, cost: vsdKwh * tariff, co2Tonnes: co2(vsdKwh) },
      saving: { kwh: savedKwh, cost: savedCost, pct: fixedKwh > 0 ? savedKwh / fixedKwh * 100 : 0, co2Tonnes: co2(savedKwh) },
      grant: grant,
      paybackYears: pays ? (price - grant) / savedCost : null,
      paybackYearsNoGrant: pays ? price / savedCost : null
    };
  }

  // ---- 3. leak and pressure ----
  function leakPctFromTest(input) {
    var load = num(input.loadSec, 'Loaded time', 0);
    var unload = num(input.unloadSec, 'Unloaded time', 0);
    if (load + unload <= 0) fail('Enter the loaded and unloaded times');
    return load / (load + unload) * 100;
  }
  function leakCost(input) {
    var inputKw = num(input.inputKw, 'Compressor power', 0);
    var leak = num(input.leakPct, 'Leak', 0, 100) / 100;
    var hours = num(input.hoursPressurised, 'Hours pressurised', 0, 8784);
    var tariff = num(input.tariff, 'Electricity price', 0);
    var kwh = inputKw * leak * hours;
    return { wastedKwh: kwh, cost: kwh * tariff, co2Tonnes: co2(kwh) };
  }
  function pressureSaving(input) {
    var annualKwh = num(input.annualKwh, 'Annual energy', 0);
    var current = num(input.currentBar, 'Current pressure', 0.1, 40);
    var target = num(input.targetBar, 'Target pressure', 0.1, 40);
    var tariff = num(input.tariff, 'Electricity price', 0);
    var pct = num(opt(input.pctPerBar, PCT_PER_BAR), 'Saving per bar', 0, 15);
    var drop = current - target;
    if (drop <= EPS) fail('Target pressure must be below the current pressure');
    if (drop > 2 + EPS) fail('This estimate only holds for reductions up to 2 bar');
    var kwh = annualKwh * pct / 100 * drop;
    return { reductionBar: drop, savedKwh: kwh, cost: kwh * tariff, co2Tonnes: co2(kwh) };
  }

  // ---- 4. receiver and MOM ----
  function receiverSize(input) {
    var q = num(input.flowM3min, 'Compressor flow', 0);
    if (q <= 0) fail('Compressor flow must be above zero');
    var band = num(opt(input.pressureBandBar, 1), 'Pressure band', 0);
    if (band <= 0) fail('Pressure band must be above zero');
    var cycles = num(opt(input.cyclesPerMin, 2), 'Cycles per minute', 0);
    if (cycles <= 0) fail('Cycles per minute must be above zero');
    var inlet = num(opt(input.inletBarAbs, 1), 'Inlet pressure', 0.5, 1.2);
    var litres = 0.25 * q * inlet / (cycles * band) * 1000;
    return { litres: litres, suggestedLitres: nextStandard(STANDARD_RECEIVER_L, litres) };
  }
  function receiverForHp(hp) {
    num(hp, 'Compressor size', 0);
    if (hp <= 0) fail('Compressor size must be above zero');
    for (var i = 0; i < VACS_RECEIVER_BY_HP.length; i++) if (hp <= VACS_RECEIVER_BY_HP[i][0] + EPS) return VACS_RECEIVER_BY_HP[i][1];
    return null;
  }
  function momCheck(input) {
    var v = num(input.volumeL, 'Receiver volume', 0);
    var p = num(input.pressureBar, 'Working pressure', 0);
    var barLitres = p * v;
    var registrable = p > 0.5 + EPS && barLitres > 100 + EPS;
    return { barLitres: barLitres, registrable: registrable };
  }

  function parseDate(s, name) {
    var m = typeof s === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) fail((name || 'Date') + ' must be in YYYY-MM-DD form');
    var y = +m[1], mo = +m[2], d = +m[3];
    var t = Date.UTC(y, mo - 1, d);
    var dt = new Date(t);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) fail((name || 'Date') + ' is not a real date');
    return { y: y, m: mo, d: d, t: t };
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function addMonths(dateStr, months) {
    var p = parseDate(dateStr);
    var total = p.y * 12 + (p.m - 1) + months;
    var y = Math.floor(total / 12), mo = total % 12;
    var lastDay = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    return y + '-' + pad(mo + 1) + '-' + pad(Math.min(p.d, lastDay));
  }
  function due(fromStr, months, todayT) {
    var dueStr = addMonths(fromStr, months);
    var days = Math.round((parseDate(dueStr).t - todayT) / 86400000);
    return { due: dueStr, daysRemaining: days, status: days < 0 ? 'overdue' : days <= 90 ? 'due-soon' : 'ok' };
  }
  function momDates(input) {
    if (!input || !input.lastExamDate) fail('Enter the date of the last examination');
    var todayT = parseDate(input.today, 'Today').t;
    parseDate(input.lastExamDate, 'Last examination date');
    return {
      exam: due(input.lastExamDate, 24, todayT),
      hydro: input.lastHydroDate ? (parseDate(input.lastHydroDate, 'Hydrotest date'), due(input.lastHydroDate, 120, todayT)) : null
    };
  }

  return {
    constants: { HP_KW: HP_KW, M3MIN_CFM: M3MIN_CFM, BAR_PSI: BAR_PSI, GRID_KG_PER_KWH: GRID_KG_PER_KWH, EXAMPLE_TARIFF: EXAMPLE_TARIFF,
      STANDARD_KW: STANDARD_KW, STANDARD_RECEIVER_L: STANDARD_RECEIVER_L, SP8: SP8, JAGUAR_HIPLUS: JAGUAR_HIPLUS, PCT_PER_BAR: PCT_PER_BAR, GRANT_SHARE: GRANT_SHARE, GRANT_CAP: GRANT_CAP },
    hpToKw: hpToKw, kwToHp: kwToHp, m3minToCfm: m3minToCfm, cfmToM3min: cfmToM3min, barToPsi: barToPsi,
    sizing: sizing, runningCost: runningCost,
    leakPctFromTest: leakPctFromTest, leakCost: leakCost, pressureSaving: pressureSaving,
    receiverSize: receiverSize, receiverForHp: receiverForHp, momCheck: momCheck, addMonths: addMonths, momDates: momDates
  };
});
