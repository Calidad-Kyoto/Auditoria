'use strict';
// Agendamiento: audio de la llamada (Drive), edición de un agendamiento ya cargado y visor de lo cargado.
const test = require('node:test');
const assert = require('node:assert');
const L = require('../js/logica.js');
const V = require('../js/vista.js');
const R = require('../js/informes.js');
const CATALOGO = require('../js/catalogo.js');
const { cargarCodigo, leerSalida } = require('./gas-sim.js');

R.usarCatalogo(CATALOGO);
const cuenta = (html, s) => html.split(s).length - 1;
const DATOS = { sucursal: 'KYOTO POSADAS', asesor: 'Asesor de prueba', cliente: 'Ana López', patente: 'AC456BD', fechaTurno: '2026-12-02', observaciones: 'Pidió turno temprano' };
const AUDIO = { nombre: 'llamada.m4a', tipo: 'audio/mp4', datos: Buffer.from('audio de prueba').toString('base64') };

function post(ctx, cuerpo) {
  return leerSalida(ctx.doPost({ postData: { contents: JSON.stringify(cuerpo) } }));
}
function hoja(planilla) {
  const h = planilla.getSheetByName('Agendamiento');
  return { h, v: (fila, col) => h.datos[fila][h.datos[0].indexOf(col)] };
}

test('el agendamiento tiene el bloque de audio (y el informe muestra el link)', () => {
  const html = V.htmlCheck('agendamiento', CATALOGO);
  assert.ok(html.includes('AUDIO DE LA LLAMADA'));
  assert.ok(html.includes('class="audio__input"') && html.includes('accept="audio/*'));
  assert.ok(html.indexOf('AUDIO DE LA LLAMADA') < html.indexOf('OBSERVACIONES'));
  assert.ok(!V.htmlCheck('checkin', CATALOGO).includes('AUDIO DE LA LLAMADA'));
  const inf = V.htmlCheck('agendamiento', CATALOGO, { Audio: 'https://drive.google.com/file/d/a1/view' });
  assert.ok(inf.includes('https://drive.google.com/file/d/a1/view') && !inf.includes('audio__input'));
  assert.ok(V.htmlCheck('agendamiento', CATALOGO, {}).includes('Sin audio cargado.'));
});

test('el audio se guarda en la carpeta de Drive y el link queda en la columna Audio', () => {
  const { ctx, planilla, drive } = cargarCodigo();
  const p = L.construirPayload('agendamiento', DATOS, { ag_saludo: true }, CATALOGO, 'envio-ag-a1', new Date('2026-11-28T15:00:00Z'));
  p.audio = AUDIO;
  const r = post(ctx, p);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.audio, 'https://drive.google.com/file/d/archivo-1/view');
  const { v } = hoja(planilla);
  assert.match(v(1, 'Audio'), /^https:\/\/drive\.google\.com\/file\/d\/archivo-1\/view$/);
  assert.deepStrictEqual(drive.carpetas.map((c) => c.nombre), ['Agendamiento – audios']);
  assert.strictEqual(drive.archivos[0].nombre, 'Agendamiento Ana López 2026-11-28.m4a');
  assert.strictEqual(drive.archivos[0].tipo, 'audio/mp4');
  assert.strictEqual(v(1, 'Última edición'), '');
});

test('el Apps Script rechaza audios inválidos o de más de 20 MB', () => {
  const { ctx } = cargarCodigo();
  const p = L.construirPayload('agendamiento', DATOS, {}, CATALOGO, 'envio-ag-a2');
  assert.strictEqual(post(ctx, Object.assign({}, p, { audio: { nombre: 'x.pdf', tipo: 'application/pdf', datos: 'AAAA' } })).error, 'audio inválido');
  assert.strictEqual(post(ctx, Object.assign({}, p, { audio: { nombre: 'x.mp3', tipo: 'audio/mpeg', datos: 'A'.repeat(28000001) } })).error, 'el audio supera los 20 MB');
});

test('editar: misma fila, misma fecha de carga, sin duplicar, y el audio se agrega o se conserva', () => {
  const { ctx, planilla, drive } = cargarCodigo();
  const original = L.construirPayload('agendamiento', DATOS, { ag_saludo: true }, CATALOGO, 'envio-ag-e1', new Date('2026-11-20T13:00:00Z'));
  assert.strictEqual(post(ctx, original).ok, true);
  const { h, v } = hoja(planilla);
  const fechaCarga = v(1, 'Fecha/Hora').getTime();
  assert.strictEqual(v(1, 'Audio'), '');

  // 1) se le agrega el audio que faltó y se tilda un ítem más
  const ed = L.construirPayload('agendamiento', DATOS, { ag_saludo: true, ag_recall: true }, CATALOGO, 'otro-id-0001', new Date('2026-11-29T18:00:00Z'));
  Object.assign(ed, { idEnvio: 'envio-ag-e1', editar: true, audio: AUDIO });
  const r = post(ctx, ed);
  assert.strictEqual(r.ok && r.editado && r.fila, 2);
  assert.ok(r.audio.startsWith('https://'), 'confirma el audio guardado');
  assert.strictEqual(h.getLastRow(), 2, 'no agrega otra fila');
  assert.strictEqual(v(1, 'Fecha/Hora').getTime(), fechaCarga, 'conserva la fecha de carga');
  assert.ok(v(1, 'Última edición') instanceof Date);
  assert.strictEqual(v(1, 'Verifica RECALL'), 'SI');
  const link = v(1, 'Audio');
  assert.ok(link.startsWith('https://'));

  // 2) una corrección sin audio nuevo conserva el que ya estaba
  const ed2 = L.construirPayload('agendamiento', Object.assign({}, DATOS, { observaciones: 'Corregido' }), { ag_saludo: true }, CATALOGO, 'otro-id-0002');
  Object.assign(ed2, { idEnvio: 'envio-ag-e1', editar: true });
  assert.strictEqual(post(ctx, ed2).editado, true);
  assert.strictEqual(v(1, 'Audio'), link);
  assert.strictEqual(v(1, 'Observaciones'), 'Corregido');
  assert.strictEqual(v(1, 'Verifica RECALL'), 'NO');
  assert.strictEqual(drive.archivos.length, 1);

  // 3) editar algo que no existe
  const ed3 = Object.assign(L.construirPayload('agendamiento', DATOS, {}, CATALOGO, 'x'), { idEnvio: 'no-existe-123', editar: true });
  assert.strictEqual(post(ctx, ed3).error, 'no se encontró el check a editar');
});

test('una hoja Agendamiento creada antes suma las columnas Audio y Última edición al final', () => {
  const { ctx, planilla } = cargarCodigo();
  ctx.configurarHojas();
  const h = planilla.getSheetByName('Agendamiento');
  h.datos[0] = h.datos[0].filter((c) => c !== 'Audio' && c !== 'Última edición');
  const p = L.construirPayload('agendamiento', DATOS, {}, CATALOGO, 'envio-ag-v1');
  p.audio = AUDIO;
  assert.strictEqual(post(ctx, p).ok, true);
  assert.ok(h.datos[0].indexOf('Audio') > h.datos[0].indexOf('ID envío'));
  assert.ok(h.datos[1][h.datos[0].indexOf('Audio')].startsWith('https://'));
});

test('del Sheet al formulario: datos y respuestas de un agendamiento guardado', () => {
  const { ctx } = cargarCodigo();
  const m = { ag_saludo: true, ag_recall: true, ag_despedida: false };
  assert.strictEqual(post(ctx, L.construirPayload('agendamiento', DATOS, m, CATALOGO, 'envio-ag-f1', new Date('2026-11-21T12:00:00Z'))).ok, true);
  const reg = post(ctx, { accion: 'registros', tipo: 'agendamiento', mes: '2026-11' }).registros[0];
  assert.deepStrictEqual(L.datosDesdeValores(reg.valores), {
    sucursal: 'KYOTO POSADAS', asesor: 'Asesor de prueba', cliente: 'Ana López', patente: 'AC456BD', fechaTurno: '2026-12-02', observaciones: 'Pidió turno temprano' });
  const marcados = L.marcadosDesdeValores('agendamiento', reg.valores, CATALOGO);
  assert.strictEqual(marcados.ag_saludo, true);
  assert.strictEqual(marcados.ag_recall, true);
  assert.strictEqual(marcados.ag_despedida, false);
  // volver a armar el envío da las mismas respuestas
  const again = L.construirPayload('agendamiento', L.datosDesdeValores(reg.valores), marcados, CATALOGO, 'x');
  assert.deepStrictEqual(again.items.filter((i) => i.ok).map((i) => i.id).sort(), ['ag_recall', 'ag_saludo']);
});

test('visor: lista del mes, audio o "Falta", filtro de los que no tienen audio y botón Editar', () => {
  const { ctx } = cargarCodigo();
  const p1 = L.construirPayload('agendamiento', DATOS, { ag_saludo: true }, CATALOGO, 'envio-ag-v2', new Date('2026-11-10T12:00:00Z'));
  p1.audio = AUDIO;
  post(ctx, p1);
  post(ctx, L.construirPayload('agendamiento', Object.assign({}, DATOS, { cliente: 'Sin <audio>' }), {}, CATALOGO, 'envio-ag-v3', new Date('2026-11-12T12:00:00Z')));
  const datos = post(ctx, { accion: 'registros', tipo: 'agendamiento', mes: '2026-11' });
  const html = R.htmlVisor({ mes: '2026-11', datos, sinAudio: false }, null);
  assert.ok(html.includes('AGENDAMIENTOS CARGADOS'));
  assert.strictEqual(cuenta(html, 'data-editar='), 2);
  assert.strictEqual(cuenta(html, '>Escuchar</a>'), 1);
  assert.strictEqual(cuenta(html, '>Falta</span>'), 1);
  assert.ok(html.includes('Sin &lt;audio&gt;'));
  const sinAudio = R.htmlVisor({ mes: '2026-11', datos, sinAudio: true }, null);
  assert.strictEqual(cuenta(sinAudio, 'data-editar='), 1);
  const editando = R.htmlVisor({ mes: '2026-11', datos, sinAudio: false }, 'envio-ag-v3');
  assert.strictEqual(cuenta(editando, 'data-editar='), 1);
  assert.ok(editando.includes('visor__fila--editando') && editando.includes('Editando…'));
  assert.ok(R.htmlVisor({ mes: '2026-11', datos: null }, null).includes('Cargando agendamientos…'));
  assert.ok(R.htmlVisor({ mes: '2026-11', error: 'Sin conexión' }, null).includes('Sin conexión'));
  // en INFORMES, el agendamiento con audio tiene su botón para escucharlo
  const lista = R.htmlLista(datos, { tipo: 'agendamiento', mes: '2026-11', sucursal: '' }, {}, CATALOGO);
  assert.strictEqual(cuenta(lista, 'class="ind-boton inf-audio"'), 1);
});
