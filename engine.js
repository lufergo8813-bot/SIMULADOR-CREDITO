/* Motor de cálculo del Simulador de crédito v5.
   Paso de simulación: quincena. Créditos mensuales pagan en la 2.ª quincena de cada mes.
   Tasas en % E.A. Todos los montos en COP. */
(function (G) {
  "use strict";
  var E = {};
  E.iq = function (ea) { return Math.pow(1 + ea / 100, 1 / 24) - 1; };
  E.im = function (ea) { return Math.pow(1 + ea / 100, 1 / 12) - 1; };
  E.pmt = function (P, i, n) { return n <= 0 ? P : (i > 0 ? P * i / (1 - Math.pow(1 + i, -n)) : P / n); };
  E.NOVAR = { vivienda: 1, libre: 1, vehiculo: 1, credimpuesto: 1 }; // líneas Amigotex que no pueden pasar a Ordinario

  /* Periodos que faltan con la cuota actual (sin abonos). null si la cuota no alcanza a cubrir intereses. */
  E.periodos = function (c) {
    var i = c.per === "q" ? E.iq(c.ea) : E.im(c.ea), b = c.saldo, n = 0;
    if (c.cuota <= b * i) return null;
    while (b > 0.5 && n < 2000) { b -= Math.min(c.cuota - b * i, b); n++; }
    return n;
  };
  E.mesesRest = function (c) { var p = E.periodos(c); return p == null ? null : (c.per === "q" ? Math.ceil(p / 2) : p); };

  /* Banda de tasa por veces ahorro. bands: [{min,max,ea}] ordenadas. */
  E.banda = function (bands, veces) {
    var v = Math.round(veces * 100) / 100;
    for (var j = 0; j < bands.length; j++) if (v <= bands[j].max + 1e-9) return { idx: j, b: bands[j], veces: v };
    return null;
  };

  function clone(d) { return d.map(function (x) { var o = {}; for (var k in x) o[k] = x[k]; return o; }); }

  /* Simula el portafolio.
     opts.mode: "min" (solo cuotas y abonos programados; lo que se libera queda como flujo libre)
                "aval" (presupuesto mensual constante; lo liberado va a la deuda de mayor tasa)
     opts.budget: presupuesto mensual (modo aval)
     opts.extras: [{tipo:'prima'|'cesantias'|'intces'|'otro', valor, mes:1-12, destino:id|''}]
     opts.m0: mes calendario del primer mes simulado (1-12), opts.y0 año */
  E.sim = function (debts, opts) {
    var D = clone(debts).filter(function (d) { return d.saldo > 0.5; });
    D.forEach(function (d) {
      d.i = d.per === "q" ? E.iq(d.ea) : E.im(d.ea); d.ti = 0; d.ts = 0; d.ex = 0; d.fin = null;
      d.bal = d.saldo;
    });
    var mode = opts.mode || "min", budget = opts.budget || 0, extras = opts.extras || [];
    var over = 0, ti = 0, ts = 0, tp = 0, free = 0, noAp = 0, rows = [], k = 0, out = 0, mi = 0, MAXQ = 2 * 600;
    function act() { return D.filter(function (d) { return d.bal > 0.5; }); }
    function apply(d, v) { var a = Math.min(v, d.bal); d.bal -= a; d.ex += a; tp += a; if (d.bal <= 0.5) { d.bal = 0; if (d.fin == null) d.fin = mi + 1; } return v - a; }
    function topRate(filter) {
      var a = act().filter(filter || function () { return true; });
      a.sort(function (x, y) { return y.ea - x.ea || x.bal - y.bal; });
      return a[0] || null;
    }
    function cascade(v, filter) { var g = 0; while (v > 0.5 && g < 50) { var t = topRate(filter); if (!t) break; v = apply(t, v); g++; } return v; }
    var monthOut = 0;
    while (act().length && k < MAXQ) {
      mi = Math.floor(k / 2);
      var endM = k % 2 === 1;
      if (k % 2 === 0) monthOut = 0;
      D.forEach(function (d) {
        if (d.bal <= 0.5) return;
        if (d.per === "q" || endM) {
          if (endM) { var sg = (d.segM || 0) + (d.segPct || 0) / 100 * d.bal; d.ts += sg; ts += sg; tp += sg; monthOut += sg; }
          var it = d.bal * d.i, cap = Math.min(Math.max(d.cuota - it, 0), d.bal);
          d.ti += it; ti += it; d.bal -= cap; tp += it + cap; monthOut += it + cap;
          if (d.bal <= 0.5) { d.bal = 0; d.fin = mi + 1; }
        }
        if (endM && d.bal > 0.5 && d.abonoM) { var b0 = d.bal; apply(d, d.abonoM); monthOut += b0 - d.bal; }
      });
      if (endM) {
        var cal = ((opts.m0 - 1 + mi) % 12) + 1;
        extras.forEach(function (x) {
          if (!(x.valor > 0) || x.mes !== cal) return;
          var v = x.valor, viv = function (d) { return d.linea === "vivienda"; };
          if (mode === "aval") {
            if (x.tipo === "cesantias") v = cascade(v, viv);
            else v = cascade(v);
          } else {
            var t = D.filter(function (d) { return d.id === x.destino && d.bal > 0.5; })[0];
            if (t && (x.tipo !== "cesantias" || t.linea === "vivienda")) v = apply(t, v);
          }
          noAp += v;
        });
        var left = budget - monthOut; if (mode === "aval" && left < -1) over = Math.max(over, -left);
        if (mode === "aval" && left > 0.5) { var l2 = cascade(left); free += l2; monthOut += left - l2; }
        else if (left > 0) free += left;
        var tb = 0; D.forEach(function (d) { tb += d.bal; });
        rows.push({ m: mi + 1, bal: tb, out: monthOut });
      }
      k++;
    }
    var per = {}; D.forEach(function (d) { per[d.id] = { fin: d.fin, ti: d.ti, ts: d.ts, ex: d.ex, nombre: d.nombre }; });
    return { meses: rows.length, ti: ti, ts: ts, tp: tp, costo: ti + ts, free: free, noAp: noAp, rows: rows, per: per, over: over, ok: k < MAXQ };
  };

  /* Pago mensual mínimo (cuotas + seguros + abonos programados) del primer mes */
  E.flujo = function (debts, withAbono) {
    var s = 0;
    debts.forEach(function (d) { if (d.saldo <= 0.5) return; s += d.cuota * (d.per === "q" ? 2 : 1) + (d.segM || 0) + (d.segPct || 0) / 100 * d.saldo + (withAbono ? (d.abonoM || 0) : 0); });
    return s;
  };

  /* Construye y evalúa escenarios. S = {debts, extras, ahorro, bands, plazo (meses), costoPct, segPct, m0, y0, pctFin, mesesFin} */
  E.asesor = function (S) {
    var debts = S.debts, ex = S.extras, o = { m0: S.m0, y0: S.y0 };
    var budget = E.flujo(debts, true);
    var mk = function (mode, ds) { return E.sim(ds, { mode: mode, budget: budget, extras: ex, m0: S.m0, y0: S.y0 }); };
    var base = mk("min", debts), acel = mk("aval", debts);
    var ords = debts.filter(function (d) { return d.amigotex && d.linea === "ordinario" && d.saldo > 0.5; });
    var ordSum = ords.reduce(function (a, d) { return a + d.saldo; }, 0);
    var ordEA = ordSum ? ords.reduce(function (a, d) { return a + d.saldo * d.ea; }, 0) / ordSum : 0;
    var ordMeses = ords.reduce(function (a, d) { var m = E.mesesRest(d); return Math.max(a, m || 0); }, 0);
    var res = [{ id: "actual", nombre: "Escenario actual (sin cambios)", sim: base, tipo: "base" },
               { id: "acel", nombre: "Acelerar: reinvertir lo que se libera en la deuda más cara", sim: acel, tipo: "acel" }];
    var evals = [];
    debts.forEach(function (T) {
      if (T.saldo <= 0.5 || (T.amigotex && T.linea === "ordinario")) return;
      var ev = { T: T, msgs: [], opts: [] };
      var mr = E.mesesRest(T), pc = T.total ? T.pagadas / T.total : 0;
      ev.mesesRest = mr; ev.pctCumplido = pc;
      ev.permitida = !(T.linea === "vivienda" || (T.amigotex && E.NOVAR[T.linea]));
      if (!ev.permitida) ev.msgs.push(T.linea === "vivienda" ? "Bloqueado: un crédito de vivienda conserva su tasa y no puede pasarse a Ordinario para bajarla." : "Bloqueado: el reglamento de Amigotex no permite novar esta línea a Ordinario.");
      var acSolo = E.sim([T], { mode: "min", extras: [], m0: S.m0 });
      ev.proximo = (pc >= (S.pctFin || 0.75)) || (mr != null && mr <= (S.mesesFin || 12)) || (acel.per[T.id] && acel.per[T.id].fin != null && acel.per[T.id].fin <= (S.mesesFin || 12));
      if (ev.proximo) ev.msgs.push("Próximo a liquidarse: no conviene refinanciarlo.");
      if (ev.permitida) {
        var cands = [];
        S.bands.forEach(function (b, j) {
          var X = Math.min(T.saldo, Math.floor(b.max * S.ahorro - ordSum));
          if (X >= 1000000) cands.push({ X: X, j: j });
        });
        var seen = {};
        cands.forEach(function (c) {
          var veces = (ordSum + c.X) / S.ahorro, bd = E.banda(S.bands, veces);
          if (!bd || seen[c.X]) return; seen[c.X] = 1;
          var P = ordSum + c.X, nQ = S.plazo * 2, cuo = E.pmt(P, E.iq(bd.b.ea), nQ);
          var nuevo = { id: "amg_new", nombre: "Ordinario Amigotex unificado", linea: "ordinario", amigotex: true, saldo: P, ea: bd.b.ea, cuota: cuo, per: "q", segPct: S.segPct || 0, segM: 0, abonoM: 0 };
          var ds = debts.filter(function (d) { return !(d.amigotex && d.linea === "ordinario") && d.id !== T.id; }).concat([nuevo]);
          var rest = T.saldo - c.X;
          if (rest > 0.5) {
            var t2 = {}; for (var q in T) t2[q] = T[q];
            var ti2 = T.per === "q" ? E.iq(T.ea) : E.im(T.ea), np = E.periodos(T) || (T.total - T.pagadas) || 1;
            t2.saldo = rest; t2.cuota = E.pmt(rest, ti2, np); t2.segM = (T.segM || 0) * rest / T.saldo; ds.push(t2);
          }
          var costo = c.X * (S.costoPct || 0) / 100;
          var sMin = mk("min", ds), sAv = mk("aval", ds);
          var total = c.X >= T.saldo - 0.5;
          cands.length && ev.opts.push({
            nombre: (total ? "Compra total" : "Compra parcial") + " de " + T.nombre + " → banda " + String(bd.b.ea).replace(".", ",") + " %",
            total: total, X: c.X, P: P, veces: bd.veces, banda: bd.b, cuotaQ: cuo, cuotaM: cuo * 2, costo: costo, rest: rest,
            min: sMin, aval: sAv, flujo: E.flujo(ds, true) - budget,
            difTasa: T.ea - bd.b.ea, subeOrd: ordSum ? bd.b.ea - ordEA : 0,
            reinicia: (ordSum > 0 && S.plazo > ordMeses) || (mr != null && S.plazo > mr), plazo: S.plazo,
            ahorroVsActual: base.costo - (sMin.costo + costo), ahorroVsAcel: acel.costo - (sAv.costo + costo),
            mesesMenos: base.meses - sAv.meses, mesesMenosAcel: acel.meses - sAv.meses
          });
        });
        // Compra total aunque no quepa en la banda deseada (para mostrar a qué banda llevaría)
        var vt = (ordSum + T.saldo) / S.ahorro, bt = E.banda(S.bands, vt);
        ev.compraTotal = { veces: Math.round(vt * 100) / 100, banda: bt ? bt.b : null, viable: !!bt };
        if (!bt) ev.msgs.push("Compra total no viable: llevaría a " + ev.compraTotal.veces.toFixed(2) + " veces, por encima de la última banda.");
      }
      ev.opts.forEach(function (op) {
        var pri = op.difTasa > 3 && (mr || 0) > 24 ? "Alta" : (op.difTasa >= 1 && (mr || 0) > 12 ? "Media" : "Baja");
        op.prioridad = pri;
        op.viable = true;
        op.recomendable = ev.permitida && !ev.proximo && op.ahorroVsAcel > Math.max(300000, 0.005 * op.P);
      });
      evals.push(ev);
    });
    var best = null;
    evals.forEach(function (ev) { ev.opts.forEach(function (op) { if (op.recomendable && (!best || op.ahorroVsAcel > best.ahorroVsAcel)) best = op; }); });
    return { budget: budget, base: base, acel: acel, evals: evals, best: best, ordSum: ordSum, ordEA: ordEA, ordMeses: ordMeses, res: res };
  };
  G.CE = E;
  if (typeof module !== "undefined") module.exports = E;
})(typeof window !== "undefined" ? window : globalThis);
