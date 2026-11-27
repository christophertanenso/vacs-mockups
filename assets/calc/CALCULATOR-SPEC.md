# VACS calculator specification

Status: draft for review by VACS. Every default marked **[VET]** needs sign-off from a compressor engineer before the site goes live.

The four calculators share one pure module, `assets/calc/calc.js`. It has no DOM access, so the same code runs in the browser and under `node --test`. The tests in `tests/calc.test.js` were written from this spec before the code.

Caveat shown beside every result:

> Based on manufacturers' published data. Real figures vary case by case, especially with the age of the compressor. Speak to us for an accurate assessment.

## Shared constants

| Constant | Value | Source |
|---|---|---|
| 1 HP | 0.7457 kW | Mechanical horsepower, exact to 4 d.p. |
| 1 m³/min | 35.3147 CFM | Unit definition |
| 1 L/s | 0.06 m³/min | Unit definition |
| 1 bar | 14.5038 psi | Unit definition |
| Grid emission factor | 0.402 kg CO2/kWh | EMA, Singapore Energy Statistics, 2024 figure **[VET yearly]** |
| Example tariff | S$0.2859/kWh | SP Group low-tension tariff, Q4 2026, before GST. User can overwrite |
| Standard motor sizes (kW) | 2.2, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250 | IEC preferred ratings |
| Standard receiver sizes (L) | 100, 150, 200, 250, 270, 300, 500, 750, 1000, 1500, 2000, 3000, 5000 | Common catalogue sizes, plus the 250 L VACS uses **[VET]** |

All invalid inputs (negative numbers, percentages outside their range, a target pressure not below the current pressure, malformed dates) throw a `RangeError` with a plain message. Nothing returns `NaN`.

## 1. Compressor sizing — `sizing(input)`

Revised 27 Nov 2026 after comparing with VACS's own formula sheet (Feb 2019) and Jaguar's Hi+ price list (Mar 2018). The earlier version used 6.5 kW per m³/min, an input-power figure for fixed-speed machines, and suggested motors one to two sizes too large.

Inputs
- `items[]`: `qty`, `flowLpm` (free air per unit while running, L/min), `usePct` (share of time in use, 0–100).
- `simultaneityPct` (default 100): share of the summed demand that occurs together.
- `bufferPct` (default 20): the single buffer VACS applies in its formula sheet (required flow × 1.2).
- `pointOfUseBar`: highest pressure needed at any tool, bar gauge.
- `pressureDropBar` (default 1.0): dryer, filters and pipework **[VET]**.

Method
1. `baseLpm = Σ qty × flowLpm × usePct/100 × simultaneityPct/100`
2. `requiredLpm = baseLpm × (1 + buffer/100)`
3. `requiredM3min = requiredLpm / 1000`; `requiredCfm = requiredM3min × 35.3147`
4. `dischargeBar = pointOfUseBar + pressureDropBar`
5. Motor (nameplate) power per unit of flow at 8 bar g: typical 5.2, range 4.6 to 5.7 kW per m³/min. These come from Jaguar's listed motor size ÷ listed air delivery at 8 bar (Hi+ models: 4.6 to 5.4; Hi models: 4.4 to 5.7). Corrected by 7% per bar away from 8 bar: `sp = sp8 × (1 + 0.07 × (dischargeBar − 8))` **[VET]**.
6. `estimatedKw = requiredM3min × sp`; `kwLow` and `kwHigh` use 4.6 and 5.7.
7. `suggestedKw` = smallest standard motor size ≥ `estimatedKw`; `suggestedHp = suggestedKw / 0.7457`.
8. `jaguar` = the smallest Jaguar Hi+ model VACS sells whose listed delivery at `dischargeBar` meets `requiredM3min`, or `null`.

Jaguar Hi+ table (Jaguar export price list, March 2018; maximum air delivery in m³/min) **[VET against the current catalogue]**

| Model | Motor kW | At 6 bar | At 8 bar |
|---|---|---|---|
| ZLS15Hi+ | 11 | 2.80 | 2.40 |
| ZLS20Hi+ | 15 | 3.49 | 3.00 |
| ZLS30Hi+ | 22 | 4.70 | 4.20 |
| ZLS50Hi+ | 37 | 7.80 | 6.80 |
| ZLS75Hi+ | 55 | 12.70 | 11.00 |
| ZLS100Hi+ | 75 | 16.80 | 14.49 |

Delivery at a pressure between 6 and 8 bar is interpolated in a straight line. Below 6 bar the 6 bar figure is used. Above 8 bar no model is matched, because the list stops at 8 bar. The source prints "3.49-30" for the ZLS-20HI+; this is read as 3.0 at 8 bar. The LS-10P to LS-30P models are not in the table because no data sheet for them is on file.

Worked example (test S1): 4 × 300 L/min at 50%, 2 × 500 at 25%, 1 × 1000 at 100%; 6 bar at the tool.
`base = 1850`, `required = 1850 × 1.2 = 2220 L/min = 2.22 m³/min = 78.40 CFM`, discharge 7 bar, `estimatedKw = 2.22 × 5.2 × 0.93 = 10.736`, band 9.497 to 11.768, suggested 11 kW (14.8 HP). Jaguar match: ZLS15Hi+ (2.60 m³/min at 7 bar).
At 8 bar at the tool (9 bar discharge) the estimate is `2.22 × 5.2 × 1.07 = 12.352 kW` and no Jaguar model is matched.

Limits: this is a demand tally, not a measurement. It ignores altitude and inlet temperature, and tool air figures come from makers' data for new tools. The Jaguar delivery figures are the maker's maximums for new machines.

## 2. Running cost and VSD payback — `runningCost(input)`

Inputs
- `motorKw` (nameplate shaft rating), `motorEffPct` (default 92) **[VET]**. `inputKw = motorKw / (eff/100)`.
- `hoursPerDay`, `daysPerYear`; `hours = hoursPerDay × daysPerYear`.
- `demandPct`: average air demand as a share of the compressor's capacity, 0–100.
- `unloadPowerPct` (default 25): power drawn when running unloaded, as a share of full-load power. US DOE gives 15 to 35% **[VET]**.
- `vsdMinSpeedPct` (default 20), `vsdDriveLossPct` (default 3) **[VET]**.
- `tariff` (S$/kWh), `newUnitPrice` (S$), `smeManufacturer` (boolean).

Method
- Fixed speed, load/unload: `avgKw = inputKw × (L + (1 − L) × unload)` where `L = demandPct/100`.
- Variable speed: `avgKw = inputKw × max(L, minSpeed) × (1 + driveLoss)`.
- `kWh = avgKw × hours`; `cost = kWh × tariff`; `saving = fixed − vsd`; `savingPct = saving / fixed`.
- `grant = smeManufacturer ? min(0.70 × newUnitPrice, 30000) : 0` (EEG Base tier, indicative only).
- `paybackYears = (newUnitPrice − grant) / savingCost`; `null` when the saving is zero or negative.
- `co2TonnesFixed = kWhFixed × 0.402 / 1000`; likewise for the saving.

Worked example (test R1): 37 kW, 92%, 10 h × 300 d, 60% demand, S$0.2859, quote S$30,000, SME.
`inputKw = 40.2174`; fixed `84,456.52 kWh`, `S$24,146.12`; VSD `74,563.04 kWh`, `S$21,317.57`; saving `9,893.48 kWh`, `S$2,828.55`, `11.71%`; grant `S$21,000`; payback `3.18 years` (10.61 without the grant); `33.95 t CO2` a year on fixed speed.
At 30% demand (R2) the saving is `34.95%`. At 100% demand (R3) the VSD uses 3% more and payback is `null`.

Limits: the fixed-speed model assumes the machine unloads fully and at once. Real machines with small receivers, modulation control or short cycling do worse, so this tends to understate the saving. It assumes the new unit has the same capacity and full-load efficiency as the old one. An old, worn compressor draws more than its nameplate suggests.

## 3. Leak and pressure cost

### `leakPctFromTest({ loadSec, unloadSec })`
With every air user shut off, time how long the compressor runs loaded and unloaded over several cycles.
`leakPct = loadSec / (loadSec + unloadSec) × 100`. Test L1: 40 s loaded, 120 s unloaded gives 25%.

### `leakCost({ inputKw, leakPct, hoursPressurised, tariff })`
`wastedKwh = inputKw × leakPct/100 × hoursPressurised`; `cost = wastedKwh × tariff`; CO2 as above.
Test L2: 40.2174 kW, 25%, 3,000 h, S$0.2859 gives `30,163.04 kWh`, `S$8,623.61`. Left pressurised all year (8,760 h) it is `S$25,180.95`.

### `pressureSaving({ annualKwh, currentBar, targetBar, tariff, pctPerBar })`
`pctPerBar` default 7 **[VET]** (US DOE: about 1% per 2 psi). `savedKwh = annualKwh × pctPerBar/100 × (currentBar − targetBar)`.
Test P1: 84,456.52 kWh, 8 to 7 bar gives `5,911.96 kWh`, `S$1,690.23`.

Limits: leaks are costed at full-load power, which is right for a load/unload machine and slightly high for a VSD. The 7% rule is linear and holds only for small changes, so reductions above 2 bar are rejected.

## 4. Receiver and MOM due dates

### `receiverSize({ flowM3min, pressureBandBar, cyclesPerMin, inletBarAbs })`
Atlas Copco Compressed Air Manual formula for a load/unload compressor:
`V = 0.25 × Q × p1 / (fmax × Δp)`, with `Q` in m³/min, `p1` inlet pressure in bar absolute (default 1.0), `fmax` cycles per minute (default 2, one cycle per 30 s) and `Δp` the load/unload band in bar (default 1.0) **[VET]**. Result in m³, reported in litres, plus the next standard receiver size.
Test V1: 2.442 m³/min, 1.0 bar band gives `305.25 L`, suggested 500 L. With a 0.5 bar band, `610.5 L`, suggested 750 L. Test V4: 1.9 m³/min gives `237.5 L`, suggested 250 L.

### `receiverForHp(hp)`
The receiver VACS pairs with each compressor size in its package pricing sheet (Feb 2019). This is shown beside the formula result as VACS's usual practice.

| Compressor | Receiver |
|---|---|
| up to 10 HP | 250 L |
| above 10 to 40 HP | 500 L |
| above 40 to 75 HP | 1,000 L |
| above 75 to 150 HP | 1,500 L |
| above 150 HP | `null` (quoted case by case) |

### `momCheck({ volumeL, pressureBar })`
`barLitres = pressureBar × volumeL`. Treated as outside registration when pressure ≤ 0.5 bar or `barLitres ≤ 100`, following MOM's pressure vessel registration guidelines **[VET against the current MOM text]**.
Tests M1–M3: 500 L at 10 bar is 5,000 bar-litres, registrable. 10 L at 10 bar is 100, exempt. 300 L at 0.5 bar is exempt.

### `momDates({ lastExamDate, lastHydroDate, today })`
Dates as `YYYY-MM-DD`. `nextExam = lastExamDate + 24 months`; `nextHydro = lastHydroDate + 10 years` (optional). Month arithmetic clamps to the last day of the month (29 Feb 2024 + 24 months = 28 Feb 2026). Each due date carries `daysRemaining` from `today` and a status: `overdue` (< 0), `due-soon` (0 to 90) or `ok`.
Tests D1–D4 cover the leap-day clamp, an overdue vessel, the 90-day boundary and a missing hydrotest date.

Limits: the 2-year and 10-year intervals are the standard ones for air receivers. An Authorised Examiner can set a shorter interval for a particular vessel, and the date that counts is the one on the MOM certificate.
