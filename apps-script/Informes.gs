/**
 * Kyoto Posventa — Informes.gs: checks guardados de un mes, para la solapa INFORMES (un PDF por check).
 *
 *   POST {accion:'registros', tipo:'checkin', mes:'2026-11', clave} →
 *     { ok, tipo, hoja, mes, meses, registros: [{ id, fecha:'2026-11-19 14:32', valores: { encabezado: texto } }] }
 *
 * Usa la misma clave optativa que INDICADORES (hoja Ajustes, Indicadores.gs).
 */

var MAX_REGISTROS = 500;

function registros_(p) {
  configurarHojas();
  var clave = claveIndicadores_();
  if (clave && String(p.clave || '').trim() !== clave) throw new Error('clave incorrecta');
  if (!HOJAS[p.tipo]) throw new Error('tipo de check desconocido');

  var tz = Session.getScriptTimeZone();
  var mes = /^\d{4}-\d{2}$/.test(String(p.mes || '')) ? p.mes : Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  var meses = {};
  meses[Utilities.formatDate(new Date(), tz, 'yyyy-MM')] = true;
  var res = { ok: true, tipo: p.tipo, hoja: HOJAS[p.tipo], mes: mes, meses: [], registros: [] };

  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS[p.tipo]);
  if (hoja && hoja.getLastRow() > 1) {
    var datos = hoja.getRange(1, 1, hoja.getLastRow(), hoja.getLastColumn()).getValues();
    var enc = datos[0].map(String);
    var cF = enc.indexOf('Fecha/Hora');
    var cId = enc.indexOf(COL_ID);
    for (var r = 1; r < datos.length; r++) {
      var f = datos[r];
      var fecha = f[cF] instanceof Date ? f[cF] : new Date(f[cF]);
      if (isNaN(fecha.getTime())) continue;
      var m = Utilities.formatDate(fecha, tz, 'yyyy-MM');
      meses[m] = true;
      if (m !== mes) continue;
      var valores = {};
      enc.forEach(function (h, c) {
        if (!h || c === cF) return;
        var v = f[c];
        valores[h] = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v === null ? '' : v);
      });
      res.registros.push({ id: String(f[cId] || 'fila-' + (r + 1)), fecha: Utilities.formatDate(fecha, tz, 'yyyy-MM-dd HH:mm'), t: fecha.getTime(), valores: valores });
    }
  }
  res.registros = res.registros.sort(function (a, b) { return b.t - a.t; }).slice(0, MAX_REGISTROS)
    .map(function (x) { return { id: x.id, fecha: x.fecha, valores: x.valores }; });
  res.meses = Object.keys(meses).sort().reverse();
  return res;
}
