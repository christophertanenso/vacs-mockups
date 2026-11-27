// Tests written from assets/calc/CALCULATOR-SPEC.md before the implementation.
// Expected values were worked out by hand arithmetic, independently of calc.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/calc/calc.js');

const near = (actual, expected, tol = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${expected} ± ${tol}, got ${actual}`);

// ---------- units ----------
test('converts horsepower to kilowatts', () => near(C.hpToKw(50), 37.285, 0.001));
test('converts kilowatts to horsepower', () => near(C.kwToHp(18.5), 24.8089, 0.001));
test('converts m3/min to CFM', () => near(C.m3minToCfm(2.442), 86.2385, 0.001));
test('converts CFM to m3/min', () => near(C.cfmToM3min(100), 2.8317, 0.001));
test('converts bar to psi', () => near(C.barToPsi(7), 101.5266, 0.001));

// ---------- 1. sizing (revised: VACS 20% buffer, Jaguar-based motor power) ----------
const S1 = {
  items: [
    { qty: 4, flowLpm: 300, usePct: 50 },
    { qty: 2, flowLpm: 500, usePct: 25 },
    { qty: 1, flowLpm: 1000, usePct: 100 },
  ],
  pointOfUseBar: 6,
};
const one = (flowLpm, pointOfUseBar, extra) => ({ items: [{ qty: 1, flowLpm, usePct: 100 }], pointOfUseBar, bufferPct: 0, ...extra });
test('S1 sizing sums demand weighted by use', () => near(C.sizing(S1).baseLpm, 1850));
test('S1 sizing adds the default 20% buffer only', () => near(C.sizing(S1).requiredLpm, 2220));
test('S1 sizing reports flow in m3/min', () => near(C.sizing(S1).requiredM3min, 2.22, 0.0005));
test('S1 sizing reports flow in CFM', () => near(C.sizing(S1).requiredCfm, 78.40));
test('S1 sizing adds default 1 bar pressure drop', () => near(C.sizing(S1).dischargeBar, 7));
test('S1 sizing estimates motor power at 5.2 kW per m3/min at 8 bar', () => near(C.sizing(S1).estimatedKw, 10.736, 0.001));
test('S1 sizing gives a low power bound', () => near(C.sizing(S1).kwLow, 9.497, 0.001));
test('S1 sizing gives a high power bound', () => near(C.sizing(S1).kwHigh, 11.768, 0.001));
test('S1 sizing suggests the next standard motor size', () => assert.equal(C.sizing(S1).suggestedKw, 11));
test('S1 sizing reports the suggestion in HP', () => near(C.sizing(S1).suggestedHp, 14.75));
test('S1 sizing matches the smallest Jaguar model that delivers the flow', () => assert.equal(C.sizing(S1).jaguar.model, 'ZLS15Hi+'));
test('S1 sizing reports the Jaguar delivery interpolated at 7 bar', () => near(C.sizing(S1).jaguar.deliveryM3min, 2.6, 0.001));
test('S1 sizing reports the Jaguar motor size', () => assert.equal(C.sizing(S1).jaguar.motorKw, 11));
test('S2 sizing raises power 7% per bar above 8 bar', () =>
  near(C.sizing({ ...S1, pointOfUseBar: 8 }).estimatedKw, 12.352, 0.001));
test('S2 sizing matches no Jaguar model above 8 bar', () =>
  assert.equal(C.sizing({ ...S1, pointOfUseBar: 8 }).jaguar, null));
test('S3 sizing applies simultaneity', () =>
  near(C.sizing({ ...S1, simultaneityPct: 50 }).baseLpm, 925));
test('S4 sizing honours a zero buffer', () =>
  near(C.sizing({ ...S1, bufferPct: 0 }).requiredLpm, 1850));
test('S5 sizing picks an exact standard size without rounding up', () =>
  assert.equal(C.sizing(one(15000 / (5.2 * 0.93), 6)).suggestedKw, 15));
test('S6 sizing returns null suggestion above the largest standard size', () =>
  assert.equal(C.sizing({ items: [{ qty: 1, flowLpm: 60000, usePct: 100 }], pointOfUseBar: 6 }).suggestedKw, null));
test('S6 sizing matches no Jaguar model above the largest delivery', () =>
  assert.equal(C.sizing(one(15000, 7)).jaguar, null));
test('S7 sizing steps up to the next Jaguar model when one falls short', () =>
  assert.equal(C.sizing(one(2700, 6)).jaguar.model, 'ZLS20Hi+'));
test('S8 sizing uses the 6 bar delivery at 6 bar discharge', () =>
  assert.equal(C.sizing(one(2700, 5)).jaguar.model, 'ZLS15Hi+'));
test('S9 sizing uses the 8 bar delivery at 8 bar discharge', () =>
  assert.equal(C.sizing(one(2700, 7)).jaguar.model, 'ZLS20Hi+'));
test('S10 sizing uses the 6 bar delivery below 6 bar', () =>
  near(C.sizing(one(1000, 3)).jaguar.deliveryM3min, 2.8, 0.001));
test('S11 sizing accepts a model whose delivery equals the requirement', () =>
  assert.equal(C.sizing(one(2400, 7)).jaguar.model, 'ZLS15Hi+'));
test('sizing rejects an empty item list', () => assert.throws(() => C.sizing({ items: [], pointOfUseBar: 6 }), RangeError));
test('sizing rejects use above 100%', () =>
  assert.throws(() => C.sizing({ items: [{ qty: 1, flowLpm: 100, usePct: 120 }], pointOfUseBar: 6 }), RangeError));
test('sizing rejects negative flow', () =>
  assert.throws(() => C.sizing({ items: [{ qty: 1, flowLpm: -5, usePct: 50 }], pointOfUseBar: 6 }), RangeError));
test('sizing rejects a missing pressure', () =>
  assert.throws(() => C.sizing({ items: [{ qty: 1, flowLpm: 100, usePct: 50 }] }), RangeError));
test('sizing rejects a negative buffer', () => assert.throws(() => C.sizing({ ...S1, bufferPct: -5 }), RangeError));

// ---------- 2. running cost ----------
const R1 = { motorKw: 37, hoursPerDay: 10, daysPerYear: 300, demandPct: 60, tariff: 0.2859, newUnitPrice: 30000, smeManufacturer: true };
test('R1 running cost derives input power from 92% motor efficiency', () => near(C.runningCost(R1).inputKw, 40.2174, 0.0005));
test('R1 running cost multiplies hours per day by days', () => assert.equal(C.runningCost(R1).hours, 3000));
test('R1 fixed-speed energy includes 25% unloaded power', () => near(C.runningCost(R1).fixed.kwh, 84456.52, 0.5));
test('R1 fixed-speed cost', () => near(C.runningCost(R1).fixed.cost, 24146.12, 0.5));
test('R1 variable-speed energy includes 3% drive loss', () => near(C.runningCost(R1).vsd.kwh, 74563.04, 0.5));
test('R1 variable-speed cost', () => near(C.runningCost(R1).vsd.cost, 21317.57, 0.5));
test('R1 saving in kWh', () => near(C.runningCost(R1).saving.kwh, 9893.48, 0.5));
test('R1 saving in dollars', () => near(C.runningCost(R1).saving.cost, 2828.55, 0.5));
test('R1 saving as a percentage', () => near(C.runningCost(R1).saving.pct, 11.71));
test('R1 grant is 70% of the quote for an SME manufacturer', () => assert.equal(C.runningCost(R1).grant, 21000));
test('R1 payback after grant', () => near(C.runningCost(R1).paybackYears, 3.18));
test('R1 payback without grant', () => near(C.runningCost(R1).paybackYearsNoGrant, 10.61));
test('R1 fixed-speed CO2 uses 0.402 kg/kWh', () => near(C.runningCost(R1).fixed.co2Tonnes, 33.95));
test('R2 saving is larger at 30% demand', () => near(C.runningCost({ ...R1, demandPct: 30 }).saving.pct, 34.95));
test('R3 no payback at 100% demand', () => assert.equal(C.runningCost({ ...R1, demandPct: 100 }).paybackYears, null));
test('R3 saving is negative 3% at 100% demand', () => near(C.runningCost({ ...R1, demandPct: 100 }).saving.pct, -3.0));
test('R4 variable speed is floored at minimum speed', () => near(C.runningCost({ ...R1, demandPct: 10 }).vsd.kwh, 24854.35, 0.5));
test('R5 grant is capped at S$30,000', () => assert.equal(C.runningCost({ ...R1, newUnitPrice: 60000 }).grant, 30000));
test('R6 no grant when not an SME manufacturer', () => assert.equal(C.runningCost({ ...R1, smeManufacturer: false }).grant, 0));
test('R7 a custom unload power changes fixed-speed energy', () =>
  near(C.runningCost({ ...R1, unloadPowerPct: 35 }).fixed.kwh, 40.2174 * (0.6 + 0.4 * 0.35) * 3000, 1));
test('running cost rejects demand above 100%', () => assert.throws(() => C.runningCost({ ...R1, demandPct: 140 }), RangeError));
test('running cost rejects more than 24 hours a day', () => assert.throws(() => C.runningCost({ ...R1, hoursPerDay: 30 }), RangeError));
test('running cost rejects more than 366 days', () => assert.throws(() => C.runningCost({ ...R1, daysPerYear: 400 }), RangeError));
test('running cost rejects a zero motor size', () => assert.throws(() => C.runningCost({ ...R1, motorKw: 0 }), RangeError));
test('running cost rejects a negative tariff', () => assert.throws(() => C.runningCost({ ...R1, tariff: -1 }), RangeError));

// ---------- 3. leak and pressure ----------
test('L1 leak percentage from a load/unload test', () => near(C.leakPctFromTest({ loadSec: 40, unloadSec: 120 }), 25));
test('leak test with no unloaded time is 100%', () => near(C.leakPctFromTest({ loadSec: 60, unloadSec: 0 }), 100));
test('leak test rejects zero total time', () => assert.throws(() => C.leakPctFromTest({ loadSec: 0, unloadSec: 0 }), RangeError));
const L2 = { inputKw: 37 / 0.92, leakPct: 25, hoursPressurised: 3000, tariff: 0.2859 };
test('L2 leak wasted energy', () => near(C.leakCost(L2).wastedKwh, 30163.04, 0.5));
test('L2 leak cost', () => near(C.leakCost(L2).cost, 8623.61, 0.5));
test('L2 leak CO2', () => near(C.leakCost(L2).co2Tonnes, 12.13));
test('L3 leak cost when pressurised all year', () => near(C.leakCost({ ...L2, hoursPressurised: 8760 }).cost, 25180.95, 0.5));
test('leak cost rejects more hours than a year holds', () => assert.throws(() => C.leakCost({ ...L2, hoursPressurised: 9000 }), RangeError));
test('leak cost rejects a leak above 100%', () => assert.throws(() => C.leakCost({ ...L2, leakPct: 130 }), RangeError));
const P1 = { annualKwh: 84456.52, currentBar: 8, targetBar: 7, tariff: 0.2859 };
test('P1 pressure saving in kWh at 7% per bar', () => near(C.pressureSaving(P1).savedKwh, 5911.96, 0.5));
test('P1 pressure saving in dollars', () => near(C.pressureSaving(P1).cost, 1690.23, 0.5));
test('P2 pressure saving scales with the reduction', () => near(C.pressureSaving({ ...P1, targetBar: 6.5 }).savedKwh, 8867.93, 0.5));
test('pressure saving rejects a target at or above current', () => assert.throws(() => C.pressureSaving({ ...P1, targetBar: 8 }), RangeError));
test('pressure saving rejects a reduction above 2 bar', () => assert.throws(() => C.pressureSaving({ ...P1, targetBar: 5 }), RangeError));

// ---------- 4. receiver and MOM ----------
test('V1 receiver volume for a 1 bar band', () => near(C.receiverSize({ flowM3min: 2.442 }).litres, 305.25, 0.05));
test('V1 receiver suggests the next standard size', () => assert.equal(C.receiverSize({ flowM3min: 2.442 }).suggestedLitres, 500));
test('V2 receiver doubles for a 0.5 bar band', () => near(C.receiverSize({ flowM3min: 2.442, pressureBandBar: 0.5 }).litres, 610.5, 0.05));
test('V2 receiver suggestion for a 0.5 bar band', () => assert.equal(C.receiverSize({ flowM3min: 2.442, pressureBandBar: 0.5 }).suggestedLitres, 750));
test('V3 receiver halves when cycling twice as often', () => near(C.receiverSize({ flowM3min: 2.442, cyclesPerMin: 4 }).litres, 152.625, 0.05));
test('V4 receiver suggests the 250 L size VACS uses', () => assert.equal(C.receiverSize({ flowM3min: 1.9 }).suggestedLitres, 250));
test('VACS pairs a 250 L receiver with a 7.5 HP compressor', () => assert.equal(C.receiverForHp(7.5), 250));
test('VACS pairs a 250 L receiver with a 10 HP compressor', () => assert.equal(C.receiverForHp(10), 250));
test('VACS pairs a 500 L receiver with a 15 HP compressor', () => assert.equal(C.receiverForHp(15), 500));
test('VACS pairs a 500 L receiver with a 40 HP compressor', () => assert.equal(C.receiverForHp(40), 500));
test('VACS pairs a 1,000 L receiver with a 50 HP compressor', () => assert.equal(C.receiverForHp(50), 1000));
test('VACS pairs a 1,000 L receiver with a 75 HP compressor', () => assert.equal(C.receiverForHp(75), 1000));
test('VACS pairs a 1,500 L receiver with a 100 HP compressor', () => assert.equal(C.receiverForHp(100), 1500));
test('VACS pairs a 1,500 L receiver with a 150 HP compressor', () => assert.equal(C.receiverForHp(150), 1500));
test('no standard pairing above 150 HP', () => assert.equal(C.receiverForHp(200), null));
test('receiverForHp rejects zero', () => assert.throws(() => C.receiverForHp(0), RangeError));
test('receiver rejects a zero pressure band', () => assert.throws(() => C.receiverSize({ flowM3min: 2, pressureBandBar: 0 }), RangeError));
test('receiver rejects zero flow', () => assert.throws(() => C.receiverSize({ flowM3min: 0 }), RangeError));

test('M1 a 500 L receiver at 10 bar is 5,000 bar-litres', () => assert.equal(C.momCheck({ volumeL: 500, pressureBar: 10 }).barLitres, 5000));
test('M1 a 500 L receiver at 10 bar needs registration', () => assert.equal(C.momCheck({ volumeL: 500, pressureBar: 10 }).registrable, true));
test('M2 exactly 100 bar-litres is exempt', () => assert.equal(C.momCheck({ volumeL: 10, pressureBar: 10 }).registrable, false));
test('M2b just over 100 bar-litres needs registration', () => assert.equal(C.momCheck({ volumeL: 10.1, pressureBar: 10 }).registrable, true));
test('M3 pressure of 0.5 bar is exempt at any volume', () => assert.equal(C.momCheck({ volumeL: 300, pressureBar: 0.5 }).registrable, false));
test('momCheck rejects a negative volume', () => assert.throws(() => C.momCheck({ volumeL: -1, pressureBar: 10 }), RangeError));

test('addMonths moves two years forward', () => assert.equal(C.addMonths('2025-03-15', 24), '2027-03-15'));
test('D1 addMonths clamps a leap day', () => assert.equal(C.addMonths('2024-02-29', 24), '2026-02-28'));
test('addMonths clamps a 31st into a 30-day month', () => assert.equal(C.addMonths('2025-08-31', 1), '2025-09-30'));
test('addMonths rejects a malformed date', () => assert.throws(() => C.addMonths('15/03/2025', 24), RangeError));
test('addMonths rejects an impossible date', () => assert.throws(() => C.addMonths('2025-02-30', 24), RangeError));

const D = { lastExamDate: '2025-03-15', lastHydroDate: '2018-06-01', today: '2026-11-27' };
test('momDates sets the next examination 24 months on', () => assert.equal(C.momDates(D).exam.due, '2027-03-15'));
test('momDates counts days to the next examination', () => assert.equal(C.momDates(D).exam.daysRemaining, 108));
test('momDates marks an examination more than 90 days away as ok', () => assert.equal(C.momDates(D).exam.status, 'ok'));
test('momDates sets the hydrotest 10 years on', () => assert.equal(C.momDates(D).hydro.due, '2028-06-01'));
test('D2 momDates marks a past examination as overdue', () =>
  assert.equal(C.momDates({ ...D, lastExamDate: '2024-06-01' }).exam.status, 'overdue'));
test('D2 momDates gives negative days when overdue', () =>
  assert.equal(C.momDates({ ...D, lastExamDate: '2024-11-26' }).exam.daysRemaining, -1));
test('D3 momDates marks exactly 90 days away as due soon', () =>
  assert.equal(C.momDates({ ...D, lastExamDate: '2025-02-25' }).exam.status, 'due-soon'));
test('D3b momDates marks 91 days away as ok', () =>
  assert.equal(C.momDates({ ...D, lastExamDate: '2025-02-26' }).exam.status, 'ok'));
test('momDates marks a due date of today as due soon', () =>
  assert.equal(C.momDates({ ...D, lastExamDate: '2024-11-27' }).exam.status, 'due-soon'));
test('D4 momDates leaves hydro null when no hydrotest date is given', () =>
  assert.equal(C.momDates({ lastExamDate: '2025-03-15', today: '2026-11-27' }).hydro, null));
test('momDates rejects a missing examination date', () => assert.throws(() => C.momDates({ today: '2026-11-27' }), RangeError));
