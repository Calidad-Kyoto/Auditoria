/* Vista de los checks: funciones puras que devuelven HTML (sin DOM).
 * Funciona en el navegador (window.Vista) y en Node (require) para los tests.
 * htmlCheck(tipo, catalogo, valores): con `valores` ({ encabezado del Sheet: valor }) dibuja el check ya completado,
 * sin controles, para los informes PDF (mismo diseño que al cargarlo).
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Vista = fabrica();
})(this, function () {
  // Opciones del desplegable "Trabajo a realizar" (Check In y Check Out).
  var TRABAJOS = [];
  for (var km = 10; km <= 150; km += 10) TRABAJOS.push('Servicio de ' + km + '.000 Km');
  TRABAJOS.push('Diagnóstico', 'Servicio Exprés');

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  // Modo informe: valores del check guardado mientras se arma el HTML (null = check para completar).
  var INF = null;
  function valor(it) { return INF ? String(INF[it.etiqueta] === undefined ? '' : INF[it.etiqueta]) : ''; }
  function sinDemora() { return INF ? '' : ' loading="lazy"'; } // en el PDF las imágenes tienen que estar cargadas

  function casillero(it) {
    if (INF) {
      var si = valor(it) === 'SI';
      // la tilde va como texto: el generador de PDF no dibuja el SVG de fondo del casillero
      return '<span class="casillero' + (si ? ' casillero--si' : '') + '" role="img" aria-label="' + esc(it.etiqueta) + ': ' + (si ? 'OK' : 'No OK') + '">' + (si ? '✓' : '') + '</span>';
    }
    return '<input type="checkbox" class="casillero" name="' + esc(it.id) + '" data-item="' + esc(it.id) + '" aria-label="' + esc(it.etiqueta) + '">';
  }
  function marcaOk(it) { return INF && valor(it) === 'SI' ? ' celda--ok' : ''; }
  function celda(it) {
    return '<label class="celda' + marcaOk(it) + '" data-item="' + esc(it.id) + '">' + casillero(it) +
      (it.img ? '<img class="icono" src="' + esc(it.img) + '" alt=""' + sinDemora() + '>' : '') +
      '<span class="etiqueta">' + it.lineas.map(esc).join('<br>') + '</span></label>';
  }
  function protocolo(it) {
    return '<label class="protocolo__item' + marcaOk(it) + '" data-item="' + esc(it.id) + '">' + casillero(it) +
      (it.titulo ? '<span class="protocolo__titulo">' + esc(it.titulo) + '</span>' : '') +
      '<span class="protocolo__texto">' + esc(it.texto) + '</span>' +
      (it.nota ? '<span class="protocolo__nota">' + esc(it.nota) + '</span>' : '') + '</label>';
  }
  var CLASE_OPCION = { 'SI': 'si', 'NO': 'no', 'NO CORRESPONDE': 'nc' };
  function pregunta(it) {
    var detalle = it.ayuda || it.foto;
    var v = valor(it);
    // en el informe, una condicional que no se mostró al completar (NO CORRESPONDE / vacía) tampoco se muestra
    var oculta = INF ? !!it.si && (v === '' || v === 'NO CORRESPONDE') : !!it.si;
    return '<fieldset class="pregunta' + (detalle ? ' pregunta--detalle' : '') + (INF && v ? ' pregunta--respondida' : '') + '" data-item="' + esc(it.id) + '"' +
      (it.obligatoria !== false && !INF ? ' data-obligatoria="1"' : '') +
      (it.si && !INF ? ' data-si-id="' + esc(it.si.id) + '" data-si-valor="' + esc(it.si.valor) + '"' : '') + (oculta ? ' hidden' : '') +
      '><legend class="pregunta__texto">' + it.lineas.map(esc).join('<br>') +
      (it.obligatoria === true ? ' <span class="obligatoria" aria-hidden="true">*</span>' : '') + '</legend>' +
      (it.ayuda ? '<p class="pregunta__ayuda">' + esc(it.ayuda) + '</p>' : '') +
      (it.foto ? '<img class="pregunta__foto" src="' + esc(it.foto) + '" alt="Ejemplo"' + sinDemora() + '>' : '') +
      '<div class="pregunta__opciones">' + it.opciones.map(function (op) {
        if (INF) {
          return '<span class="opcion"><span class="opcion__marca' + (v === op ? ' opcion__marca--' + CLASE_OPCION[op] : '') + '">' + esc(op) + '</span></span>';
        }
        return '<label class="opcion"><input type="radio" class="respuesta" name="' + esc(it.id) + '" value="' + esc(op) +
          '" data-item="' + esc(it.id) + '"><span>' + esc(op) + '</span></label>';
      }).join('') + '</div></fieldset>';
  }
  function observacion(it) {
    if (INF) {
      var v = valor(it).trim();
      return '<div class="observacion' + (it.linea ? ' observacion--linea' : '') + '" data-item="' + esc(it.id) + '"' + (it.si && !v ? ' hidden' : '') +
        '><span class="observacion__titulo">' + it.lineas.map(esc).join('<br>') + '</span>' +
        '<div class="respuesta-texto respuesta-texto--informe">' + (v ? esc(v) : '—') + '</div></div>';
    }
    var control = it.linea
      ? '<input type="text" class="respuesta-texto" name="' + esc(it.id) + '" data-item="' + esc(it.id) + '" maxlength="200" autocomplete="off">'
      : '<textarea class="respuesta-texto" name="' + esc(it.id) + '" data-item="' + esc(it.id) + '" rows="3" maxlength="2000"></textarea>';
    return '<label class="observacion' + (it.linea ? ' observacion--linea' : '') + '" data-item="' + esc(it.id) + '"' +
      (it.obligatoria === true ? ' data-obligatoria="1"' : '') +
      (it.si ? ' data-si-id="' + esc(it.si.id) + '" data-si-valor="' + esc(it.si.valor) + '" hidden' : '') +
      '><span class="observacion__titulo">' + it.lineas.map(esc).join('<br>') + '</span>' + control + '</label>';
  }
  function itemCuestionario(it) {
    return it.observacion ? observacion(it) : pregunta(it);
  }
  // En el informe cada fila de la grilla va en su propio bloque, para que el corte de página no parta una fila.
  function filas(items, n, clase) {
    var out = [];
    for (var i = 0; i < items.length; i += n) {
      out.push('<div class="grilla grilla--' + n + clase + ' grilla--fila">' + items.slice(i, i + n).map(celda).join('') + '</div>');
    }
    return '<div class="grilla-filas' + clase.replace('grilla--', 'grilla-filas--') + '">' + out.join('') + '</div>';
  }
  function seccion(sec) {
    if (INF && sec.tipo === 'grilla') return filas(sec.items, sec.columnas, '');
    if (INF && sec.tipo === 'grilla-roja') return filas(sec.items, 3, ' grilla--roja');
    var celdas = sec.items.map(celda).join('');
    switch (sec.tipo) {
      case 'grilla': return '<div class="grilla grilla--' + sec.columnas + '" data-seccion="' + esc(sec.id) + '">' + celdas + '</div>';
      // en el informe el título va rotado con transform: el generador de PDF no soporta writing-mode vertical
      case 'ofrecemos': return '<div class="ofrecemos"><div class="ofrecemos__titulo">' + (INF ? '<span>OFRECEMOS</span>' : 'OFRECEMOS') + '</div><div class="grilla grilla--3">' + celdas + '</div></div>';
      case 'postentrega': return '<div class="grilla grilla--3 postentrega">' + celdas + '</div>';
      case 'grilla-roja': return '<div class="grilla grilla--3 grilla--roja">' + celdas + '</div>';
      case 'protocolo-inicio': return '<div class="protocolo protocolo--inicio">' + sec.items.map(protocolo).join('') + '</div>';
      case 'protocolo-cierre': return '<div class="protocolo protocolo--cierre">' + sec.items.map(protocolo).join('') + '</div>';
      case 'preguntas': return '<div class="preguntas" data-seccion="' + esc(sec.id) + '">' +
        (sec.titulo ? '<h3 class="seccion__titulo">' + esc(sec.titulo) + '</h3>' : '') +
        (sec.descripcion || []).map(function (l) { return '<p class="seccion__desc">' + esc(l) + '</p>'; }).join('') +
        sec.items.map(itemCuestionario).join('') + '</div>';
      default: throw new Error('tipo de sección desconocido: ' + sec.tipo);
    }
  }
  function bloqueFotos(c) {
    if (!INF) {
      return '<div class="fotos"><h3 class="observaciones__titulo">IMÁGENES DE LA ORDEN</h3><p class="fotos__ayuda">' + esc(c.fotos.ayuda) +
        ' (hasta ' + c.fotos.max + ')</p><label class="fotos__boton">+ Agregar fotos<input type="file" class="fotos__input" accept="image/*" multiple></label>' +
        '<div class="fotos__lista"></div></div>';
    }
    var links = String(INF['Fotos'] || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    return '<div class="fotos"><h3 class="observaciones__titulo">IMÁGENES DE LA ORDEN</h3><p class="fotos__ayuda">' +
      (links.length ? links.length + (links.length === 1 ? ' foto adjunta' : ' fotos adjuntas') + ' (carpeta de Drive «Auditoría de OR – fotos»):' : 'Sin fotos adjuntas.') +
      '</p>' + (links.length ? '<ol class="fotos__links">' + links.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ol>' : '') + '</div>';
  }
  function bloqueAudio(c) {
    if (!INF) {
      return '<div class="audio"><h3 class="observaciones__titulo">AUDIO DE LA LLAMADA</h3><p class="fotos__ayuda">' + esc(c.audio.ayuda) + '</p>' +
        '<label class="fotos__boton">+ Elegir audio<input type="file" class="audio__input" accept="audio/*,.mp3,.m4a,.ogg,.opus,.wav,.aac,.amr"></label>' +
        '<div class="audio__elegido"></div></div>';
    }
    var link = String(INF['Audio'] || '').trim();
    return '<div class="audio"><h3 class="observaciones__titulo">AUDIO DE LA LLAMADA</h3><p class="fotos__ayuda">' +
      (link ? 'Grabación guardada en la carpeta de Drive «Agendamiento – audios»:' : 'Sin audio cargado.') + '</p>' +
      (link ? '<p class="fotos__links">' + esc(link) + '</p>' : '') + '</div>';
  }
  function bloqueObservaciones() {
    if (!INF) {
      return '<div class="observaciones"><h3 class="observaciones__titulo">OBSERVACIONES</h3>' +
        '<textarea name="observaciones" class="observaciones__texto" rows="5" maxlength="2000" placeholder="Cualquier comentario sobre este control"></textarea></div>';
    }
    var obs = String(INF['Observaciones'] || '').trim();
    return '<div class="observaciones"><h3 class="observaciones__titulo">OBSERVACIONES</h3>' +
      '<div class="observaciones__texto observaciones__texto--informe">' + (obs ? esc(obs) : 'Sin observaciones.') + '</div></div>';
  }
  function htmlCheck(tipo, catalogo, valores) {
    var c = catalogo[tipo];
    INF = valores || null;
    try {
      return '<section class="check check--' + esc(tipo) + (INF ? ' check--informe' : '') + '" data-tipo="' + esc(tipo) + '"><h2 class="pestana">' + esc(c.titulo) + '</h2>' +
        (c.intro ? '<p class="check__intro">' + esc(c.intro) + '</p>' : '') +
        (c.fotos ? bloqueFotos(c) : '') +
        c.secciones.map(seccion).join('') +
        (c.audio ? bloqueAudio(c) : '') +
        (c.observaciones ? bloqueObservaciones() : '') +
        '</section>';
    } finally {
      INF = null;
    }
  }
  function campo(nombre, etiqueta, control) {
    return '<label class="campo"><span>' + etiqueta + '</span>' + control + '</label>';
  }
  function opcionesLista(lista, vacia) {
    return '<option value="" disabled selected>' + vacia + '</option>' + (lista || []).map(function (op) {
      return '<option value="' + esc(op) + '">' + esc(op) + '</option>';
    }).join('');
  }
  function htmlDatos(tipo, sucursales, listas) {
    var ops = '<option value="" disabled selected>Elegí la sucursal</option>' + sucursales.map(function (s) {
      return '<option value="' + esc(s.nombre) + '">' + esc(s.nombre) + '</option>';
    }).join('');
    var h = campo('sucursal', 'Sucursal', '<select name="sucursal" required>' + ops + '</select>');
    if (tipo === 'auditoria') {
      listas = listas || {};
      return '<div class="datos" data-tipo="auditoria">' + h +
        campo('or', 'Ingrese el número de referencia de la orden. *', '<input name="or" inputmode="numeric" autocomplete="off" required>') +
        campo('fechaCierre', 'Ingrese la fecha de cierre de la orden. *', '<input name="fechaCierre" type="date" required>') +
        campo('aps', 'Ingrese el número de operario del APS. *', '<select name="aps" required>' + opcionesLista(listas.aps, 'Elegir') + '</select>') +
        campo('mecanico', 'Ingrese el número de operario del mecánico. *', '<select name="mecanico" required>' + opcionesLista(listas.mecanico, 'Elegir') + '</select>') +
        campo('firmaCalidad', 'Firma de control de calidad *', '<select name="firmaCalidad" required>' + opcionesLista(listas.mecanico, 'Elegir') + '</select>') +
        '</div>';
    }
    h += campo('asesor', tipo === 'agendamiento' ? 'Quién atendió' : 'Asesor', '<select name="asesor" required><option value="" disabled selected>Elegí primero la sucursal</option></select>');
    if (tipo === 'checkin' || tipo === 'checkout') h += campo('or', 'N° de Ref.', '<input name="or" inputmode="numeric" autocomplete="off" required>');
    if (tipo !== 'general') {
      h += campo('patente', 'Patente', '<input name="patente" autocapitalize="characters" autocomplete="off" required>');
      h += campo('cliente', 'Cliente', '<input name="cliente" autocomplete="off" required>');
    }
    if (tipo === 'checkin' || tipo === 'checkout') {
      h += campo('trabajo', 'Trabajo a realizar', '<select name="trabajo" required>' + opcionesLista(TRABAJOS, 'Elegir') + '</select>');
    }
    if (tipo === 'agendamiento') h += campo('fechaTurno', 'Fecha del turno', '<input name="fechaTurno" type="date" required>');
    return '<div class="datos" data-tipo="' + esc(tipo) + '">' + h + '</div>';
  }
  function opcionesAsesores(sucursales, nombre) {
    var s = sucursales.filter(function (x) { return x.nombre === nombre; })[0];
    if (!s || !s.asesores.length) return '<option value="" disabled selected>Sin asesores cargados en la hoja Config</option>';
    return '<option value="" disabled selected>Elegí el asesor</option>' + s.asesores.map(function (a) {
      return '<option value="' + esc(a) + '">' + esc(a) + '</option>';
    }).join('');
  }
  function textoProgreso(marcados, total) {
    return marcados + ' / ' + total + ' · ' + (total ? Math.round(marcados * 100 / total) : 0) + ' %';
  }
  return { TRABAJOS: TRABAJOS, esc: esc, htmlCheck: htmlCheck, htmlDatos: htmlDatos, opcionesAsesores: opcionesAsesores, textoProgreso: textoProgreso };
});
