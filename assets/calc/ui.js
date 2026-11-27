/* Page wiring for calculators.html. All arithmetic lives in calc.js. */
(function () {
  'use strict';
  var C = window.VACSCalc;
  var $ = function (id) { return document.getElementById(id); };
  var val = function (id) { var v = $(id).value; return v === '' ? NaN : +v; };
  var money = function (n) { return 'S$' + Math.round(n).toLocaleString('en-SG'); };
  var n0 = function (n) { return Math.round(n).toLocaleString('en-SG'); };
  var set = function (id, t) { $(id).textContent = t; };
  function guard(errId, outIds, fn) {
    var box = $(errId);
    try { fn(); box.hidden = true; }
    catch (e) {
      if (!(e instanceof RangeError)) throw e;
      box.textContent = e.message + '.'; box.hidden = false;
      outIds.forEach(function (i) { set(i, '–'); });
    }
  }
  function fmtDate(s) {
    var p = s.split('-'), m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return +p[2] + ' ' + m[+p[1] - 1] + ' ' + p[0];
  }
  function todayStr() {
    var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }

  // ---- 1 sizing ----
  var rows = $('szRows');
  function addRow(name, lpm, use, qty) {
    var tr = document.createElement('tr');
    tr.innerHTML = '<td><input type="text" aria-label="Air user"></td><td><input type="number" min="0" step="1" aria-label="Quantity"></td>' +
      '<td><input type="number" min="0" step="10" aria-label="Litres per minute each"></td><td><input type="number" min="0" max="100" step="5" aria-label="In use percent"></td>' +
      '<td><button type="button" aria-label="Remove row">×</button></td>';
    var inp = tr.querySelectorAll('input');
    inp[0].value = name; inp[1].value = qty || 1; inp[2].value = lpm; inp[3].value = use;
    tr.querySelector('button').addEventListener('click', function () { tr.remove(); sizing(); });
    rows.appendChild(tr);
  }
  function sizing() {
    guard('szErr', ['szFlow', 'szP', 'szKw', 'szJag'], function () {
      var items = [].map.call(rows.children, function (tr) {
        var i = tr.querySelectorAll('input');
        return { qty: i[1].value === '' ? NaN : +i[1].value, flowLpm: i[2].value === '' ? NaN : +i[2].value, usePct: i[3].value === '' ? NaN : +i[3].value };
      });
      var r = C.sizing({ items: items, pointOfUseBar: val('szBar'), pressureDropBar: val('szDrop'), simultaneityPct: val('szSim'), bufferPct: val('szBuf') });
      set('szFlow', r.requiredM3min.toFixed(2) + ' m³/min');
      set('szFlow2', n0(r.requiredLpm) + ' L/min · ' + n0(r.requiredCfm) + ' CFM (before the buffer: ' + n0(r.baseLpm) + ' L/min)');
      set('szP', r.dischargeBar.toFixed(1) + ' bar');
      set('szP2', n0(C.barToPsi(r.dischargeBar)) + ' psi at the compressor');
      if (r.suggestedKw === null) { set('szKw', 'Above 250 kW'); set('szKw2', 'About ' + n0(r.estimatedKw) + ' kW. A system this size needs a site study.'); }
      else { set('szKw', r.suggestedKw + ' kW · ' + n0(r.suggestedHp) + ' HP'); set('szKw2', 'Estimated ' + r.estimatedKw.toFixed(1) + ' kW (range ' + r.kwLow.toFixed(1) + ' to ' + r.kwHigh.toFixed(1) + '), rounded up to a standard size'); }
      if (r.jaguar) { set('szJag', r.jaguar.model); set('szJag2', r.jaguar.motorKw + ' kW motor, listed at ' + r.jaguar.deliveryM3min.toFixed(2) + ' m³/min at ' + r.dischargeBar.toFixed(1) + ' bar'); }
      else if (r.dischargeBar > 8) { set('szJag', 'Ask us'); set('szJag2', 'our list covers 6 to 8 bar; higher pressures are specified case by case'); }
      else { set('szJag', 'Ask us'); set('szJag2', 'above our largest listed model; this needs a site study'); }
    });
    if (!$('szErr').hidden) { set('szFlow2', ''); set('szP2', ''); set('szKw2', ''); set('szJag2', ''); }
  }
  if (rows) {
    addRow('Assembly station', 300, 50, 4); addRow('Blow-off nozzle bank', 500, 25, 2); addRow('Packing machine', 1000, 100, 1);
    $('szAdd').addEventListener('click', function () {
      var p = ($('szPreset').value || 'Other air user|0|50').split('|');
      addRow(p[0], +p[1], +p[2], 1); $('szPreset').value = ''; sizing();
    });
    $('sizing').addEventListener('input', sizing); sizing();
  }

  // ---- 2 running cost ----
  function running() {
    set('rcLoadV', $('rcLoad').value + '%');
    guard('rcErr', ['rcFix', 'rcVsd', 'rcSave', 'rcGrant', 'rcPay'], function () {
      var size = val('rcSize');
      var r = C.runningCost({
        motorKw: $('rcUnit').value === 'hp' ? C.hpToKw(size) : size, motorEffPct: val('rcEff'),
        hoursPerDay: val('rcHrs'), daysPerYear: val('rcDays'), demandPct: val('rcLoad'),
        unloadPowerPct: val('rcUnl'), vsdMinSpeedPct: val('rcMin'), vsdDriveLossPct: val('rcLoss'),
        tariff: val('rcTar'), newUnitPrice: val('rcPrice'), smeManufacturer: $('rcSme').checked
      });
      set('rcFix', money(r.fixed.cost)); set('rcFix2', n0(r.fixed.kwh) + ' kWh · ' + r.fixed.co2Tonnes.toFixed(1) + ' t CO2 per year');
      set('rcVsd', money(r.vsd.cost)); set('rcVsd2', n0(r.vsd.kwh) + ' kWh per year');
      set('rcGrant', money(r.grant)); set('rcGrant2', $('rcSme').checked ? 'indicative: up to 70%, cap S$30,000' : 'tick the box if you are an SME manufacturer');
      if (r.paybackYears === null) {
        set('rcSave', 'No saving'); set('rcSave2', 'variable speed would use ' + Math.abs(r.saving.pct).toFixed(0) + '% more at this demand');
        set('rcPay', 'Does not pay back'); set('rcPay2', 'a fixed-speed machine suits a steady, near-full load');
      } else {
        set('rcSave', money(r.saving.cost)); set('rcSave2', r.saving.pct.toFixed(0) + '% · ' + n0(r.saving.kwh) + ' kWh · ' + r.saving.co2Tonnes.toFixed(1) + ' t CO2 less per year');
        set('rcPay', r.paybackYears.toFixed(1) + ' years'); set('rcPay2', r.grant > 0 ? 'after the grant (' + r.paybackYearsNoGrant.toFixed(1) + ' years without it)' : 'on energy saving alone');
      }
    });
  }
  if ($('running')) { $('running').addEventListener('input', running); running(); }

  // ---- 3 leaks and pressure ----
  function leaks() {
    var test = $('lkMode').value === 'test';
    $('lkTest').hidden = !test; $('lkPctRow').hidden = test;
    guard('lkErr', ['lkRate', 'lkCost'], function () {
      var pct = test ? C.leakPctFromTest({ loadSec: val('lkLoad'), unloadSec: val('lkUnl') }) : val('lkPct');
      var r = C.leakCost({ inputKw: val('lkSize') / 0.92, leakPct: pct, hoursPressurised: val('lkHrs'), tariff: val('lkTar') });
      set('lkRate', pct.toFixed(0) + '%'); set('lkCost', money(r.cost));
      set('lkCost2', n0(r.wastedKwh) + ' kWh · ' + r.co2Tonnes.toFixed(1) + ' t CO2 per year');
    });
    guard('prErr', ['prSave'], function () {
      var r = C.pressureSaving({ annualKwh: val('prKwh'), currentBar: val('prNow'), targetBar: val('prTo'), tariff: val('lkTar') });
      set('prSave', money(r.cost)); set('prSave2', n0(r.savedKwh) + ' kWh per year for ' + r.reductionBar.toFixed(1) + ' bar lower');
    });
    if (!$('prErr').hidden) set('prSave2', '');
  }
  if ($('leaks')) { $('leaks').addEventListener('input', leaks); leaks(); }

  // ---- 4 receiver and MOM ----
  var label = { ok: 'OK', 'due-soon': 'Due within 90 days', overdue: 'Overdue' };
  function dueText(d) { return d.daysRemaining < 0 ? Math.abs(d.daysRemaining) + ' days overdue' : d.daysRemaining + ' days from today'; }
  function receiver() {
    guard('rvErr', ['rvL', 'rvStd', 'rvPair'], function () {
      var r = C.receiverSize({ flowM3min: val('rvFlow'), pressureBandBar: val('rvBand') });
      set('rvL', n0(r.litres) + ' L'); set('rvStd', r.suggestedLitres === null ? 'Above 5,000 L' : n0(r.suggestedLitres) + ' L');
      var pair = C.receiverForHp(val('rvHp'));
      set('rvPair', pair === null ? 'Quoted case by case' : n0(pair) + ' L'); set('rvPair2', pair === null ? 'above 150 HP' : 'with a ' + val('rvHp') + ' HP compressor');
    });
    if (!$('rvErr').hidden) set('rvPair2', '');
    guard('mmErr', ['mmReg', 'mmNext', 'mmHy'], function () {
      var c = C.momCheck({ volumeL: val('mmVol'), pressureBar: val('mmBar') });
      set('mmReg', c.registrable ? 'Registration needed' : 'Likely exempt');
      set('mmReg2', n0(c.barLitres) + ' bar-litres' + (c.registrable ? ', above the 100 bar-litre threshold' : ', at or below the threshold. Confirm with an Authorised Examiner.'));
      var d = C.momDates({ lastExamDate: $('mmExam').value, lastHydroDate: $('mmHydro').value || undefined, today: todayStr() });
      set('mmNext', fmtDate(d.exam.due)); $('mmNext2').innerHTML = '<span class="status ' + d.exam.status + '">' + label[d.exam.status] + '</span> ' + dueText(d.exam);
      if (d.hydro) { set('mmHy', fmtDate(d.hydro.due)); $('mmHy2').innerHTML = '<span class="status ' + d.hydro.status + '">' + label[d.hydro.status] + '</span> ' + dueText(d.hydro); }
      else { set('mmHy', 'Not entered'); set('mmHy2', 'add the last hydrostatic test date'); }
    });
    if (!$('mmErr').hidden) { set('mmReg2', ''); set('mmNext2', ''); set('mmHy2', ''); }
  }
  if ($('receiver')) { $('receiver').addEventListener('input', receiver); receiver(); }

  // ---- gated report (mockup) ----
  [].forEach.call(document.querySelectorAll('[data-report]'), function (b) {
    b.addEventListener('click', function () {
      $('report').hidden = false; set('reportTitle', 'Email me the working: ' + b.getAttribute('data-report'));
      $('report').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('rpName').focus({ preventScroll: true });
    });
  });
  if ($('reportForm')) $('reportForm').addEventListener('submit', function (e) { e.preventDefault(); this.querySelector('button').textContent = 'Thank you. This form is a mockup; nothing was sent.'; });
})();
