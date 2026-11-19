'use strict';
// Solapa INFORMES: checks guardados (Informes.gs) y el informe de cada uno (js/informes.js + Vista en modo informe).
const test = require('node:test');
const assert = require('node:assert');
const L = require('../js/logica.js');
const V = require('../js/vista.js');
const R = require('../js/informes.js');
const CATALOGO = require('../js/catalogo.js');
const { cargarCodigo, leerSalida } = require('./gas-sim.js');

const cuenta = (html, s) => html.split(s).length - 1;
function post(ctx, cuerpo) {
  return leerSalida(ctx.doPost({ postData: { contents: JSON.stringify(cuerpo) } }));
}

function cargar() {
  const app = cargarCodigo();
  const { ctx } = app;
  const datosCi = { sucursal: 'KYOTO CORRIENTES', asesor: 'Asesor de prueba', or: '4521', patente: 'AB123CD', cliente: 'Juan Pérez',
    trabajo: 'Servicio de 20.000 Km', observaciones: 'Cliente <apurado>' };
  // 3 de 26 tildados
  assert.ok(post(ctx, L.construirPayload('checkin', datosCi, { ci_lavado: true, ci_datos_cliente: true, of_traslado: true }, CATALOGO, 'envio-inf-01', new Date('2026-11-18T17:32:00Z'))).ok);
  assert.ok(post(ctx, L.construirPayload('checkin', Object.assign({}, datosCi, { or: '4600', sucursal: 'KYOTO POSADAS' }), {}, CATALOGO, 'envio-inf-02', new Date('2026-11-19T12:05:00Z'))).ok);
  assert.ok(post(ctx, L.construirPayload('checkin', datosCi, {}, CATALOGO, 'envio-inf-03', new Date('2026-10-30T12:00:00Z'))).ok);
  const m = Object.fromEntries(L.itemsDe(CATALOGO, 'auditoria').filter((i) => i.opciones).map((i) => [i.id, 'SI']));
  m.au_a1 = 'NO';
  m.au_b1 = 'NO';           // B2 a B6 no corresponden (no se mostraron al completar)
  m.au_a6 = 'Falta firma';
  const au = L.construirPayload('auditoria', { sucursal: 'KYOTO RESISTENCIA', or: '778899', fechaCierre: '2026-11-04', aps: '551 - Mathias Alegre',
    mecanico: '94 - Britos Cristian', firmaCalidad: '229 - Navarro Leonardo Luis' }, m, CATALOGO, 'envio-inf-04', new Date('2026-11-10T14:00:00Z'),
    [{ nombre: 'o.jpg', tipo: 'image/jpeg', datos: Buffer.from('x').toString('base64') }]);
  assert.ok(post(ctx, au).ok);
  return app;
}

test('el Apps Script devuelve los checks del mes, del más nuevo al más viejo, con todas las columnas', () => {
  const { ctx } = cargar();
  const r = post(ctx, { accion: 'registros', tipo: 'checkin', mes: '2026-11' });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.hoja, 'Check In');
  assert.deepStrictEqual(r.registros.map((x) => x.id), ['envio-inf-02', 'envio-inf-01']);
  assert.ok(r.meses.includes('2026-10') && r.meses.includes('2026-11'));
  const x = r.registros[1];
  assert.strictEqual(x.fecha, '2026-11-18 14:32'); // hora de Argentina
  assert.strictEqual(x.valores['Nº OR'], '4521');
  assert.strictEqual(x.valores['Trabajo a realizar'], 'Servicio de 20.000 Km');
  assert.strictEqual(x.valores['Lavado'], 'SI');
  assert.strictEqual(x.valores['Protecciones'], 'NO');
  assert.strictEqual(x.valores['Observaciones'], 'Cliente <apurado>');
  assert.ok(!('Fecha/Hora' in x.valores));
  assert.strictEqual(post(ctx, { accion: 'registros', tipo: 'checkin', mes: '2026-10' }).registros.length, 1);
  assert.strictEqual(post(ctx, { accion: 'registros', tipo: 'lavadero' }).error, 'tipo de check desconocido');
});

test('los informes usan la misma clave optativa que los indicadores', () => {
  const { ctx, planilla } = cargar();
  planilla.getSheetByName('Ajustes').datos[1][1] = 'KYOTO1';
  assert.strictEqual(post(ctx, { accion: 'registros', tipo: 'checkin', mes: '2026-11' }).error, 'clave incorrecta');
  assert.strictEqual(post(ctx, { accion: 'registros', tipo: 'checkin', mes: '2026-11', clave: 'KYOTO1' }).ok, true);
});

test('% OK / No OK de un check guardado', () => {
  const { ctx } = cargar();
  const ci = post(ctx, { accion: 'registros', tipo: 'checkin', mes: '2026-11' }).registros[1];
  assert.deepStrictEqual(R.resumen('checkin', ci.valores, CATALOGO), { ok: 3, no: 23, nc: 0, pctOk: 12, pctNo: 88 });
  const au = post(ctx, { accion: 'registros', tipo: 'auditoria', mes: '2026-11' }).registros[0];
  // B2-B6 (5) no corresponden; D2 (D1 = SI) y B3 tampoco → 22 - 5 - 1 = 16 puntuables, 2 NO (A1 y B1)
  const r = R.resumen('auditoria', au.valores, CATALOGO);
  assert.deepStrictEqual([r.ok, r.no, r.nc, r.pctOk, r.pctNo], [14, 2, 6, 88, 12]);
});

test('el informe dibuja el check tal cual se completó, con logo, datos, fecha de carga y % OK / No OK', () => {
  const { ctx } = cargar();
  const ci = post(ctx, { accion: 'registros', tipo: 'checkin', mes: '2026-11' }).registros[1];
  const html = R.htmlRegistro('checkin', ci, CATALOGO, V, '2026-11-19 10:00');
  assert.ok(html.includes('src="img/logo-nissan-kyoto.png"'));
  assert.ok(html.includes('<h1>Informe Check In</h1>'));
  assert.ok(html.includes('Cargado el 18/11/2026 14:32'));
  assert.ok(html.includes('<span>N° de Ref.</span><b>4521</b>'));
  assert.ok(html.includes('<span>Trabajo a realizar</span><b>Servicio de 20.000 Km</b>'));
  assert.ok(html.includes('<span>OK</span><b>12 %</b>') && html.includes('<span>No OK</span><b>88 %</b>'));
  // mismas celdas e íconos que al completar, con 3 casilleros tildados y sin controles
  assert.strictEqual(cuenta(html, 'class="casillero'), 26);
  assert.strictEqual(cuenta(html, 'casillero--si'), 3);
  assert.ok(html.includes('src="img/ci_lavado.png"') && html.includes('src="img/of_traslado.png"'));
  assert.ok(!/<input|<textarea|<select/.test(html));
  assert.ok(!html.includes('loading="lazy"'));
  assert.ok(html.includes('OFRECEMOS'));
  assert.ok(html.includes('Cliente &lt;apurado&gt;') && !html.includes('<apurado>'));
  assert.strictEqual(cuenta(html, 'grilla--fila'), 5); // 20 ítems en filas de 4
});

test('auditoría: respuestas marcadas, condicionales ocultas, observaciones de sección y fotos adjuntas', () => {
  const { ctx } = cargar();
  const au = post(ctx, { accion: 'registros', tipo: 'auditoria', mes: '2026-11' }).registros[0];
  const html = R.htmlRegistro('auditoria', au, CATALOGO, V);
  assert.strictEqual(cuenta(html, 'opcion__marca--si'), 14);
  assert.strictEqual(cuenta(html, 'opcion__marca--no'), 2);
  assert.ok(html.includes('data-item="au_b2" hidden'), 'B2 no se mostró al completar');
  assert.ok(html.includes('src="img/au_a1.jpg"'));
  assert.ok(html.includes('Falta firma'));
  assert.ok(html.includes('1 foto adjunta') && html.includes('https://drive.google.com/file/d/archivo-1/view'));
  assert.ok(html.includes('<span>Firma de control de calidad</span><b>229 - Navarro Leonardo Luis</b>'));
  assert.ok(html.includes('<span>Fecha de cierre</span><b>04/11/2026</b>'));
});

test('general: el nombre del cliente aparece sólo si se respondió NO', () => {
  const v = { 'Sucursal': 'KYOTO POSADAS', 'Asesor': 'X', 'Control No show': 'NO', 'Control No show – Nombre del cliente': 'Juan Pérez',
    'Control de recordatorio de turnos': 'SI', 'Control de recordatorio de turnos – Nombre del cliente': '',
    'Control de uso de EPP': 'NO CORRESPONDE', 'Control de uso de cobertores de capot de vehículos': 'SI', 'Observaciones': '' };
  const html = V.htmlCheck('general', CATALOGO, v);
  assert.ok(html.includes('Juan Pérez'));
  assert.ok(html.includes('data-item="ge_recordatorio_cliente" hidden'));
  assert.strictEqual(cuenta(html, 'opcion__marca--nc'), 1);
  assert.ok(html.includes('Sin observaciones.'));
  assert.deepStrictEqual(R.resumen('general', v, CATALOGO), { ok: 2, no: 1, nc: 1, pctOk: 67, pctNo: 33 });
});

test('lista con selección y nombres de archivo', () => {
  const { ctx } = cargar();
  const d = post(ctx, { accion: 'registros', tipo: 'checkin', mes: '2026-11' });
  const f = { tipo: 'checkin', mes: '2026-11', sucursal: '' };
  const lista = R.htmlLista(d, f, { 'envio-inf-01': true }, CATALOGO);
  assert.strictEqual(cuenta(lista, 'class="inf-sel"'), 2);
  assert.ok(lista.includes('Descargar seleccionados (1)'));
  assert.ok(lista.includes('data-inf-pdf="envio-inf-02"'));
  assert.ok(lista.includes('18/11/2026 14:32'));
  const solo = R.htmlLista(d, Object.assign({}, f, { sucursal: 'KYOTO POSADAS' }), {}, CATALOGO);
  assert.strictEqual(cuenta(solo, 'class="inf-sel"'), 1);
  assert.ok(solo.includes(' disabled>Descargar seleccionados (0)'));
  assert.ok(R.htmlLista({ mes: '2026-12', registros: [] }, f, {}, CATALOGO).includes('No hay checks de Check In cargados en diciembre 2026.'));
  assert.strictEqual(R.nombreArchivo('checkin', [d.registros[1]], '2026-11'), 'Informe Check In - OR 4521 · AB123CD - 18-11-2026.pdf');
  assert.strictEqual(R.nombreArchivo('checkin', d.registros, '2026-11'), 'Informes Check In - 2 checks - noviembre 2026.pdf');
  const controles = R.htmlControles(f, d, ['KYOTO CORRIENTES']);
  assert.ok(controles.includes('<option value="agendamiento">Agendamiento</option>'));
  assert.ok(controles.includes('<option value="2026-10">Octubre 2026</option>'));
});
