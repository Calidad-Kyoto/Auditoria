/* Solapa INFORMES: lista de checks guardados y el HTML de cada informe PDF (el check tal cual se completó,
 * con logo, datos, fecha de carga y % OK / No OK). Sin DOM: window.Informes en el navegador, require en Node.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Informes = fabrica();
})(this, function () {
  // 'mensual' no es un check: es el informe general del mes de todas las sucursales (Indicadores.htmlInformeMensual).
  var TIPOS = [['mensual', 'General – informe del mes (todas las sucursales)'], ['checkin', 'Check In'], ['checkout', 'Check Out'],
    ['agendamiento', 'Agendamiento'], ['general', 'General'], ['auditoria', 'Auditoría de OR']];
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  // Datos de cabecera de cada informe: [rótulo, encabezado de la columna en el Sheet]
  var CHECK = [['Sucursal', 'Sucursal'], ['Asesor', 'Asesor'], ['N° de Ref.', 'Nº OR'], ['Patente', 'Patente'], ['Cliente', 'Cliente'], ['Trabajo a realizar', 'Trabajo a realizar']];
  var DATOS = {
    checkin: CHECK,
    checkout: CHECK,
    agendamiento: [['Sucursal', 'Sucursal'], ['Quién atendió', 'Asesor'], ['Cliente', 'Cliente'], ['Patente', 'Patente'], ['Fecha del turno', 'Fecha del turno']],
    general: [['Sucursal', 'Sucursal'], ['Asesor', 'Asesor']],
    auditoria: [['Sucursal', 'Sucursal'], ['N° de referencia de la orden', 'Nº OR'], ['Fecha de cierre', 'Fecha de cierre'], ['APS', 'APS'],
      ['Mecánico', 'Mecánico'], ['Firma de control de calidad', 'Firma de control de calidad']]
  };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function mayuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function nombreMes(mes) {
    var p = String(mes || '').split('-');
    var n = MESES[Number(p[1]) - 1];
    return n ? n + ' ' + p[0] : String(mes || '');
  }
  // '2026-11-19 14:32' → '19/11/2026 14:32' · '2026-11-19' → '19/11/2026'
  function fechaLinda(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(s || ''));
    if (!m) return String(s || '');
    return m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] + ':' + m[5] : '');
  }
  function hojaDe(tipo) { return (TIPOS.filter(function (t) { return t[0] === tipo; })[0] || [tipo, tipo])[1]; }
  function itemsDe(catalogo, tipo) {
    var out = [];
    catalogo[tipo].secciones.forEach(function (s) { s.items.forEach(function (i) { out.push(i); }); });
    return out;
  }

  // % OK / No OK de un check guardado: SI = OK, NO = No OK; NO CORRESPONDE y vacías no cuentan.
  function resumen(tipo, valores, catalogo) {
    var r = { ok: 0, no: 0, nc: 0 };
    itemsDe(catalogo, tipo).forEach(function (it) {
      if (it.observacion) return;
      var v = valores[it.etiqueta];
      if (v === 'SI') r.ok++;
      else if (v === 'NO') r.no++;
      else if (v === 'NO CORRESPONDE') r.nc++;
    });
    var total = r.ok + r.no;
    r.pctOk = total ? Math.round(r.ok * 100 / total) : null;
    r.pctNo = total ? 100 - r.pctOk : null;
    return r;
  }

  function filtrar(registros, sucursal) {
    return (registros || []).filter(function (r) { return !sucursal || r.valores.Sucursal === sucursal; });
  }
  function quien(tipo, v) { return tipo === 'auditoria' ? v['APS'] : v['Asesor']; }
  function referencia(tipo, v) {
    if (tipo === 'general') return '—';
    if (tipo === 'agendamiento') return [v['Cliente'], v['Patente']].filter(Boolean).join(' · ');
    return ['OR ' + (v['Nº OR'] || '—'), v['Patente']].filter(Boolean).join(' · ');
  }
  function chip(p) {
    var e = p === null ? 'sin' : p >= 90 ? 'ok' : p >= 75 ? 'alerta' : 'mal';
    return '<span class="ind-chip ind-chip--' + e + '">' + (p === null ? '—' : p + ' %') + '</span>';
  }

  function htmlControles(f, datos, sucursales) {
    var meses = (datos && datos.meses) || [f.mes];
    return '<div class="ind-controles">' +
      '<label class="campo"><span>Tipo de check</span><select id="inf-tipo">' + TIPOS.map(function (t) {
        return '<option value="' + t[0] + '"' + (t[0] === f.tipo ? ' selected' : '') + '>' + esc(t[1]) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="campo"><span>Mes</span><select id="inf-mes">' + meses.map(function (m) {
        return '<option value="' + esc(m) + '"' + (m === f.mes ? ' selected' : '') + '>' + esc(mayuscula(nombreMes(m))) + '</option>';
      }).join('') + '</select></label>' +
      (f.tipo === 'mensual' ? '' : '<label class="campo"><span>Sucursal</span><select id="inf-sucursal"><option value="">Todas las sucursales</option>' +
      (sucursales || []).map(function (s) {
        return '<option value="' + esc(s) + '"' + (s === f.sucursal ? ' selected' : '') + '>' + esc(s) + '</option>';
      }).join('') + '</select></label>') +
      '<div class="ind-acciones"><button type="button" id="inf-buscar" class="ind-boton">Actualizar</button></div></div>';
  }

  function htmlLista(datos, f, seleccion, catalogo) {
    if (!datos) return '<p class="ind-nada">Cargando checks guardados…</p>';
    var regs = filtrar(datos.registros, f.sucursal);
    var hoja = hojaDe(f.tipo);
    if (!regs.length) {
      return '<p class="ind-nada">No hay checks de ' + esc(hoja) + ' cargados en ' + esc(nombreMes(datos.mes)) +
        (f.sucursal ? ' para ' + esc(f.sucursal) : '') + '.</p>';
    }
    var elegidos = regs.filter(function (r) { return seleccion[r.id]; }).length;
    var todos = elegidos === regs.length;
    return '<div class="inf-barra"><label class="inf-todos"><input type="checkbox" id="inf-todos"' + (todos ? ' checked' : '') + '> Seleccionar todos (' + regs.length + ')</label>' +
      '<button type="button" id="inf-descargar" class="ind-boton ind-boton--rojo"' + (elegidos ? '' : ' disabled') + '>Descargar seleccionados (' + elegidos + ')</button>' +
      '<span class="inf-ayuda">Los seleccionados salen en un mismo PDF, uno detrás de otro.</span></div>' +
      '<div class="ind-tabla-caja"><table class="ind-tabla inf-tabla"><thead><tr><th></th><th>Cargado el</th><th>Sucursal</th><th>' +
      (f.tipo === 'auditoria' ? 'APS' : f.tipo === 'agendamiento' ? 'Quién atendió' : 'Asesor') + '</th><th>Referencia</th><th>% OK</th><th>% No OK</th><th></th></tr></thead><tbody>' +
      regs.map(function (r) {
        var res = resumen(f.tipo, r.valores, catalogo);
        return '<tr><td><input type="checkbox" class="inf-sel" data-id="' + esc(r.id) + '"' + (seleccion[r.id] ? ' checked' : '') +
          ' aria-label="Seleccionar el check del ' + esc(fechaLinda(r.fecha)) + '"></td>' +
          '<td class="ind-num">' + esc(fechaLinda(r.fecha)) + '</td><td>' + esc(String(r.valores.Sucursal || '').replace(/^KYOTO /, '')) + '</td>' +
          '<td>' + esc(quien(f.tipo, r.valores) || '—') + '</td><td>' + esc(referencia(f.tipo, r.valores)) + '</td>' +
          '<td class="ind-num">' + chip(res.pctOk) + '</td><td class="ind-num">' + (res.pctNo === null ? '—' : res.pctNo + ' %') + '</td>' +
          '<td class="inf-acciones"><button type="button" class="ind-boton inf-pdf" data-inf-pdf="' + esc(r.id) + '">PDF</button>' +
          (/^https:\/\//.test(r.valores['Audio'] || '') ? '<a class="ind-boton inf-audio" href="' + esc(r.valores['Audio']) + '" target="_blank" rel="noopener">Audio</a>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // Un informe: cabecera con logo, datos + fecha de carga + % OK / No OK, y el check tal cual se completó.
  function htmlRegistro(tipo, registro, catalogo, vista, emitido) {
    var v = registro.valores;
    var r = resumen(tipo, v, catalogo);
    var datos = DATOS[tipo].map(function (d) {
      var x = v[d[1]];
      if (d[1] === 'Fecha del turno' || d[1] === 'Fecha de cierre') x = fechaLinda(x);
      return '<div class="registro__dato"><span>' + esc(d[0]) + '</span><b>' + esc(x || '—') + '</b></div>';
    }).join('') + '<div class="registro__dato registro__dato--fecha"><span>Fecha de carga</span><b>' + esc(fechaLinda(registro.fecha)) + '</b></div>';
    var barra = r.pctOk === null ? '' : '<div class="ind-barra"><span class="ind-barra__si" style="width:' + r.pctOk +
      '%"></span><span class="ind-barra__no" style="width:' + r.pctNo + '%"></span></div>';
    return '<div class="registro registro--' + esc(tipo) + '">' +
      '<header class="informe__cabecera"><img class="informe__logo" src="img/logo-nissan-kyoto.png" alt="Nissan Kyoto">' +
      '<div class="informe__titulos"><h1>Informe ' + esc(hojaDe(tipo)) + '</h1><p>Cargado el ' + esc(fechaLinda(registro.fecha)) + '</p></div></header>' +
      '<div class="registro__resumen"><div class="registro__datos">' + datos + '</div>' +
      '<div class="registro__pct"><div class="registro__caja registro__caja--ok"><span>OK</span><b>' + (r.pctOk === null ? '—' : r.pctOk + ' %') + '</b><small>' + r.ok + ' ítems</small></div>' +
      '<div class="registro__caja registro__caja--no"><span>No OK</span><b>' + (r.pctNo === null ? '—' : r.pctNo + ' %') + '</b><small>' + r.no + ' ítems</small></div>' +
      barra + (r.nc ? '<small class="registro__nc">No corresponde: ' + r.nc + '</small>' : '') + '</div></div>' +
      vista.htmlCheck(tipo, catalogo, v) +
      '<footer class="informe__pie">Kyoto Automotores · Concesionario Oficial Nissan · Posventa · ' + esc(hojaDe(tipo)) +
      ' cargado el ' + esc(fechaLinda(registro.fecha)) + (emitido ? ' · Emitido el ' + esc(fechaLinda(emitido)) : '') + '</footer></div>';
  }

  // Visor al pie de AGENDAMIENTO: lo ya cargado en el mes, con el audio y un botón para editar.
  // v: { mes, datos (respuesta de 'registros'), sinAudio, error }
  function htmlVisor(v, editandoId) {
    var datos = v.datos;
    var meses = (datos && datos.meses) || [v.mes];
    var mes = (datos && datos.mes) || v.mes;
    var cab = '<h2 class="pestana">AGENDAMIENTOS CARGADOS</h2>' +
      '<p class="check__intro">Tocá <b>Editar</b> para corregir un agendamiento o agregarle el audio que faltó. Los cambios se guardan en la misma fila del Sheet.</p>' +
      '<div class="ind-controles"><label class="campo"><span>Mes</span><select id="visor-mes">' + meses.map(function (m) {
        return '<option value="' + esc(m) + '"' + (m === mes ? ' selected' : '') + '>' + esc(mayuscula(nombreMes(m))) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="inf-todos"><input type="checkbox" id="visor-sin-audio"' + (v.sinAudio ? ' checked' : '') + '> Sólo los que no tienen audio</label>' +
      '<div class="ind-acciones"><button type="button" id="visor-actualizar" class="ind-boton">Actualizar</button></div></div>';
    if (v.error) return cab + '<p class="ind-error">' + esc(v.error) + '</p>';
    if (!datos) return cab + '<p class="ind-nada">Cargando agendamientos…</p>';
    var regs = datos.registros.filter(function (r) { return !v.sinAudio || !String(r.valores['Audio'] || '').trim(); });
    if (!regs.length) {
      return cab + '<p class="ind-nada">' + (v.sinAudio && datos.registros.length
        ? 'Todos los agendamientos de ' + esc(nombreMes(mes)) + ' tienen audio.'
        : 'No hay agendamientos cargados en ' + esc(nombreMes(mes)) + '.') + '</p>';
    }
    return cab + '<div class="ind-tabla-caja"><table class="ind-tabla inf-tabla visor__tabla"><thead><tr><th>Cargado el</th><th>Sucursal</th>' +
      '<th>Quién atendió</th><th>Cliente</th><th>Patente</th><th>Turno</th><th>% OK</th><th>Audio</th><th></th></tr></thead><tbody>' +
      regs.map(function (r) {
        var x = r.valores;
        var audio = String(x['Audio'] || '').trim();
        var editando = r.id === editandoId;
        return '<tr class="visor__fila' + (editando ? ' visor__fila--editando' : '') + '"><td class="ind-num">' + esc(fechaLinda(r.fecha)) + '</td>' +
          '<td>' + esc(String(x['Sucursal'] || '').replace(/^KYOTO /, '')) + '</td><td>' + esc(x['Asesor'] || '—') + '</td>' +
          '<td>' + esc(x['Cliente'] || '—') + '</td><td>' + esc(x['Patente'] || '—') + '</td><td>' + esc(fechaLinda(x['Fecha del turno']) || '—') + '</td>' +
          '<td class="ind-num">' + chip(resumen('agendamiento', x, CATALOGO_VISOR.catalogo).pctOk) + '</td>' +
          '<td>' + (/^https:\/\//.test(audio) ? '<a class="visor__audio" href="' + esc(audio) + '" target="_blank" rel="noopener">Escuchar</a>' : '<span class="visor__falta">Falta</span>') + '</td>' +
          '<td>' + (editando ? '<span class="visor__editando">Editando…</span>' : '<button type="button" class="ind-boton inf-pdf" data-editar="' + esc(r.id) + '">Editar</button>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  // El visor necesita el catálogo para el % OK; se lo pasa app.js (en Node lo pasan los tests).
  var CATALOGO_VISOR = { catalogo: null };
  function usarCatalogo(c) { CATALOGO_VISOR.catalogo = c; }

  function nombreArchivo(tipo, registros, mes) {
    var nombre;
    if (registros.length === 1) {
      var r = registros[0];
      var ref = tipo === 'general' ? String(r.valores.Sucursal || '').replace(/^KYOTO /, '') : referencia(tipo, r.valores);
      nombre = 'Informe ' + hojaDe(tipo) + ' - ' + ref + ' - ' + fechaLinda(r.fecha).slice(0, 10).replace(/\//g, '-');
    } else {
      nombre = 'Informes ' + hojaDe(tipo) + ' - ' + registros.length + ' checks - ' + nombreMes(mes);
    }
    return nombre.replace(/[\\/:*?"<>|]/g, '-') + '.pdf';
  }

  return {
    TIPOS: TIPOS, DATOS: DATOS, esc: esc, nombreMes: nombreMes, fechaLinda: fechaLinda, hojaDe: hojaDe,
    resumen: resumen, filtrar: filtrar, htmlControles: htmlControles, htmlLista: htmlLista, htmlRegistro: htmlRegistro,
    nombreArchivo: nombreArchivo, htmlVisor: htmlVisor, usarCatalogo: usarCatalogo
  };
});
