/**
 * Kyoto Posventa — Guardar.gs: POST que agrega un check a su hoja (o, con editar: true, corrige el check
 * que tiene ese idEnvio). Fotos y audio van a carpetas de Drive y en la hoja queda el link.
 */

function doPost(e) {
  var res;
  try {
    var p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (p.accion === 'indicadores') res = indicadores_(p); // Indicadores.gs
    else if (p.accion === 'registros') res = registros_(p); // Informes.gs
    else if (p.accion === 'guardar') res = guardarCheck_(p);
    else throw new Error('accion desconocida');
  } catch (err) {
    res = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return responder_(res);
}

// ───────────────────────── Guardar ─────────────────────────

function validar_(p) {
  if (!HOJAS[p.tipo]) throw new Error('tipo de check desconocido');
  if (typeof p.idEnvio !== 'string' || p.idEnvio.length < 8 || p.idEnvio.length > 64) throw new Error('idEnvio inválido');
  var d = p.datos || {};
  REQUERIDOS[p.tipo].forEach(function (k) {
    if (!d[k] || !String(d[k]).trim()) throw new Error('falta el dato: ' + k);
  });
  var suc = leerConfig_().filter(function (s) { return s.nombre === d.sucursal; })[0];
  if (!suc) throw new Error('Sucursal desconocida');
  if (REQUERIDOS[p.tipo].indexOf('asesor') >= 0 && suc.asesores.indexOf(d.asesor) < 0) throw new Error('Asesor no habilitado para esa sucursal');
  if (!Array.isArray(p.items) || !p.items.length) throw new Error('el check no tiene ítems');
  var vistas = {};
  p.items.forEach(function (it) {
    if (!it || typeof it.etiqueta !== 'string' || !it.etiqueta.trim()) throw new Error('ítem inválido');
    if (it.texto !== undefined) {
      if (typeof it.texto !== 'string' || it.texto.length > MAX_OBSERVACIONES) throw new Error('texto inválido: ' + it.etiqueta);
    } else if (it.valor !== undefined ? VALORES.indexOf(it.valor) < 0 : typeof it.ok !== 'boolean') {
      throw new Error('respuesta inválida: ' + it.etiqueta);
    }
    if (vistas[it.etiqueta]) throw new Error('ítem repetido: ' + it.etiqueta);
    vistas[it.etiqueta] = true;
  });
  if (d.observaciones !== undefined && String(d.observaciones).length > MAX_OBSERVACIONES) {
    throw new Error('las observaciones superan los ' + MAX_OBSERVACIONES + ' caracteres');
  }
  if (p.audio !== undefined) {
    var a = p.audio;
    if (!a || !/^audio\//.test(String(a.tipo)) || typeof a.datos !== 'string' || !a.datos) throw new Error('audio inválido');
    if (a.datos.length > MAX_AUDIO_BASE64) throw new Error('el audio supera los 20 MB');
  }
  if (p.fotos !== undefined) {
    if (!Array.isArray(p.fotos) || p.fotos.length > MAX_FOTOS) throw new Error('se pueden adjuntar hasta ' + MAX_FOTOS + ' fotos');
    p.fotos.forEach(function (f) {
      if (!f || !/^image\//.test(String(f.tipo)) || typeof f.datos !== 'string' || !f.datos || f.datos.length > 7000000) {
        throw new Error('foto inválida');
      }
    });
  }
}

// Carpeta de Drive guardada en las propiedades del script (la crea la primera vez).
function carpeta_(propiedad, nombre) {
  var props = PropertiesService.getScriptProperties();
  var carpeta = null;
  var id = props.getProperty(propiedad);
  if (id) { try { carpeta = DriveApp.getFolderById(id); } catch (e) { carpeta = null; } }
  if (!carpeta) {
    carpeta = DriveApp.createFolder(nombre);
    props.setProperty(propiedad, carpeta.getId());
  }
  return carpeta;
}

// Guarda el audio de la llamada (Agendamiento) en Drive y devuelve el link.
function guardarAudio_(p) {
  if (!p.audio) return '';
  var carpeta = carpeta_('CARPETA_AUDIOS_ID', CARPETA_AUDIOS);
  var ext = (String(p.audio.nombre || '').match(/\.[\w]{1,5}$/) || [''])[0];
  var nombre = 'Agendamiento ' + String(p.datos.cliente || '').replace(/[\\/:*?"<>|]/g, '-') + ' ' + String(p.creado || '').slice(0, 10) + ext;
  var blob = Utilities.newBlob(Utilities.base64Decode(p.audio.datos), p.audio.tipo, nombre);
  return carpeta.createFile(blob).getUrl();
}

// Guarda las fotos en una carpeta de Drive (la crea la primera vez) y devuelve sus links.
function guardarFotos_(p) {
  if (!p.fotos || !p.fotos.length) return '';
  var carpeta = carpeta_('CARPETA_FOTOS_ID', CARPETA_FOTOS);
  var base = 'OR ' + String(p.datos.or || '').replace(/[^\w-]/g, '') + ' ' + String(p.creado || '').slice(0, 10);
  return p.fotos.map(function (f, i) {
    var ext = f.tipo === 'image/png' ? '.png' : '.jpg';
    var blob = Utilities.newBlob(Utilities.base64Decode(f.datos), f.tipo, base + ' (' + (i + 1) + ')' + ext);
    return carpeta.createFile(blob).getUrl();
  }).join('\n');
}

// Lo que se escribe en la celda del ítem: texto (observación), valor (pregunta) o SI/NO (casillero).
function valorDe_(it) {
  if (it.texto !== undefined) return String(it.texto).trim();
  return it.valor !== undefined ? it.valor : (it.ok ? 'SI' : 'NO');
}

// Sólo las respuestas SI/NO cuentan para el cumplimiento (no las observaciones, ni NO CORRESPONDE, ni vacías).
function puntuable_(it) {
  return it.texto === undefined && (valorDe_(it) === 'SI' || valorDe_(it) === 'NO');
}

function guardarCheck_(p) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    configurarHojas();
    validar_(p);
    var hoja = hojaDeCheck_(p.tipo);
    var enc = encabezados_(hoja);

    var colId = enc.indexOf(COL_ID);
    var filaEditar = 0;
    if (hoja.getLastRow() > 1) {
      var ids = hoja.getRange(2, colId + 1, hoja.getLastRow() - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) !== p.idEnvio) continue;
        if (!p.editar) return { ok: true, duplicado: true, fila: i + 2 };
        filaEditar = i + 2;
        break;
      }
    }
    if (p.editar && !filaEditar) throw new Error('no se encontró el check a editar');

    // Columnas que faltan en una hoja ya creada: campos fijos agregados después (al final) e ítems nuevos.
    var nuevas = FIJAS[p.tipo].concat(p.items.map(function (it) { return it.etiqueta; }))
      .filter(function (et, i, todas) { return enc.indexOf(et) < 0 && todas.indexOf(et) === i; });
    if (nuevas.length) {
      hoja.getRange(1, enc.length + 1, 1, nuevas.length).setValues([nuevas]).setFontWeight('bold');
      enc = enc.concat(nuevas);
    }

    // Los ítems "NO CORRESPONDE" no cuentan para el cumplimiento.
    var valores = p.items.map(valorDe_);
    var puntuables = p.items.filter(puntuable_);
    var okCount = puntuables.filter(function (it) { return valorDe_(it) === 'SI'; }).length;
    var aplicables = puntuables.length;
    // Al editar se parte de la fila guardada: se conservan la fecha de carga, las columnas que el envío no trae
    // y el audio / las fotos si no se mandan nuevos.
    var anterior = filaEditar ? hoja.getRange(filaEditar, 1, 1, enc.length).getValues()[0] : null;
    var fotos = guardarFotos_(p);
    var audio = guardarAudio_(p);
    var fecha = new Date(p.creado);
    if (isNaN(fecha.getTime())) fecha = new Date();
    var fila = enc.map(function (h, c) {
      if (h === 'Fecha/Hora') return anterior ? anterior[c] : fecha;
      if (h === '% Cumplimiento') return aplicables ? Math.round(okCount * 100 / aplicables) : '';
      if (h === 'Ítems OK') return okCount;
      if (h === 'Ítems totales') return aplicables;
      if (h === COL_ID) return p.idEnvio;
      if (h === 'Fotos') return fotos || (anterior ? anterior[c] : '');
      if (h === 'Audio') return audio || (anterior ? anterior[c] : '');
      if (h === 'Última edición') return anterior ? new Date() : '';
      if (CAMPOS[h]) return String(p.datos[CAMPOS[h]] || '').trim();
      return anterior ? anterior[c] : '';
    });
    p.items.forEach(function (it, i) { fila[enc.indexOf(it.etiqueta)] = valores[i]; });
    if (filaEditar) {
      hoja.getRange(filaEditar, 1, 1, fila.length).setValues([fila]);
      return { ok: true, duplicado: false, editado: true, fila: filaEditar, audio: audio || undefined };
    }
    hoja.appendRow(fila);
    // `audio` confirma a la página que el audio quedó guardado (un script viejo no lo devuelve)
    return { ok: true, duplicado: false, fila: hoja.getLastRow(), audio: audio || undefined };
  } finally {
    lock.releaseLock();
  }
}
