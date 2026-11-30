/* app.js — único archivo que toca el DOM.
 * Usa window.CATALOGO, window.Logica, window.Vista, window.Indicadores, window.Informes y window.POSVENTA_CONFIG.
 */
(function () {
  'use strict';

  var CATALOGO = window.CATALOGO;
  var Logica = window.Logica;
  var Vista = window.Vista;
  var Indicadores = window.Indicadores;
  var Informes = window.Informes;
  var ENDPOINT = ((window.POSVENTA_CONFIG || {}).ENDPOINT || '').trim();
  var MARCADOR = 'PEGAR_AQUI_LA_URL_DEL_APPS_SCRIPT';
  var TIPOS = ['checkin', 'checkout', 'agendamiento', 'general', 'auditoria', 'indicadores', 'informes'];
  var MAX_INFORMES = 40; // por PDF: cada informe es una imagen por página y muchos juntos traban la tablet
  var TEXTO_BOTON = { checkin: 'GUARDAR CHECK IN', checkout: 'GUARDAR CHECK OUT', agendamiento: 'GUARDAR AGENDAMIENTO',
    general: 'GUARDAR GENERAL', auditoria: 'GUARDAR AUDITORÍA' };
  var CAMPOS_LIBRES = ['or', 'patente', 'cliente', 'fechaTurno', 'observaciones', 'fechaCierre', 'aps', 'mecanico', 'firmaCalidad', 'trabajo'];
  var LADO_FOTO = 1600; // px del lado mayor al comprimir las fotos
  // Generador de PDF del informe de indicadores: se carga sólo al tocar "Descargar PDF".
  var HTML2PDF = { src: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.14.0/html2pdf.bundle.min.js',
    integridad: 'sha512-+9GoO5OUX2MmPRHUH5dnOY+KGReMLcxywEvQxvAI0y5JxXh/lkz99dKj4xdYfODP3dMFsoZRz4CF/vHcaqa2Ag==' };
  var CLAVE_IND = 'posventa_clave_ind';

  var $app = document.getElementById('app');
  var $avisos = document.getElementById('avisos');
  var $progreso = document.getElementById('progreso');
  var $guardar = document.getElementById('guardar');

  var estado = { tipo: 'checkin', sucursales: null, listas: {}, porTipo: {},
    ind: { datos: null, firma: '', mes: '', sucursal: '', error: '', pideClave: false },
    inf: { tipo: 'checkin', mes: '', sucursal: '', datos: null, sel: {} },
    visor: { mes: '', datos: null, sinAudio: false, error: '' } };
  // audio: grabación elegida para subir (Agendamiento) · editando: check guardado que se está corrigiendo
  TIPOS.forEach(function (t) { estado.porTipo[t] = { datos: {}, marcados: {}, fotos: [], audio: null, editando: null }; });
  Informes.usarCatalogo(CATALOGO);

  // ───────── localStorage (siempre con try/catch) ─────────

  function leerLS(clave) {
    try { var v = localStorage.getItem(clave); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function escribirLS(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) { /* sin almacenamiento: seguimos igual */ }
  }

  // ───────── Avisos ─────────

  var avisos = {};
  var ORDEN_AVISOS = ['endpoint', 'config', 'edicion', 'validacion', 'rechazo', 'pendientes', 'ind'];
  function aviso(clave, html) {
    if (html) avisos[clave] = html; else delete avisos[clave];
    $avisos.innerHTML = ORDEN_AVISOS.filter(function (k) { return avisos[k]; }).map(function (k) { return avisos[k]; }).join('');
  }
  function htmlAviso(tipo, texto, accion, textoBoton) {
    return '<div class="aviso' + (tipo === 'error' ? ' aviso--error' : '') + '"><div>' + texto + '</div>' +
      (accion ? '<button type="button" class="aviso__boton" data-accion="' + accion + '">' + textoBoton + '</button>' : '') + '</div>';
  }

  // ───────── Config de sucursales y asesores (JSONP + caché) ─────────

  var nConfig = 0;
  function cargarConfig() {
    if (!ENDPOINT || ENDPOINT === MARCADOR) { usarCacheConfig(); return; }
    var nombre = '__posventaCfg' + (++nConfig);
    var script = document.createElement('script');
    var terminado = false;
    var reloj = setTimeout(function () { fin(null); }, 10000);
    function fin(res) {
      if (terminado) return;
      terminado = true;
      clearTimeout(reloj);
      window[nombre] = function () {};
      if (script.parentNode) script.parentNode.removeChild(script);
      if (res && res.ok && Array.isArray(res.sucursales)) {
        escribirLS('posventa_config', { guardado: new Date().toISOString(), sucursales: res.sucursales, listas: res.listas || {} });
        aviso('config', null);
        aplicarSucursales(res.sucursales, res.listas);
      } else {
        usarCacheConfig();
      }
    }
    window[nombre] = fin;
    script.onerror = function () { fin(null); };
    script.src = ENDPOINT + '?accion=config&callback=' + nombre + '&t=' + Date.now();
    document.body.appendChild(script);
  }

  function usarCacheConfig() {
    var cache = leerLS('posventa_config');
    if (cache && Array.isArray(cache.sucursales)) {
      aplicarSucursales(cache.sucursales, cache.listas);
      return;
    }
    if (ENDPOINT && ENDPOINT !== MARCADOR) {
      aviso('config', htmlAviso('error', 'No se pudo leer la lista de asesores. Revisá la conexión.', 'reintentar-config', 'Reintentar'));
    }
    aplicarSucursales([]);
  }

  function aplicarSucursales(lista, listas) {
    estado.sucursales = lista;
    estado.listas = listas || {};
    dibujar();
  }

  // ───────── Dibujo de la sub-solapa activa ─────────

  function tipoDesdeHash() {
    var t = (location.hash || '').replace('#', '');
    return TIPOS.indexOf(t) >= 0 ? t : 'checkin';
  }

  function precargarUltimo(datos) {
    if (datos.sucursal) return;
    var ultimo = leerLS('posventa_ultimo');
    if (ultimo && ultimo.sucursal) { datos.sucursal = ultimo.sucursal; datos.asesor = ultimo.asesor || ''; }
  }

  function marcarSubsolapa(tipo) {
    Array.prototype.forEach.call(document.querySelectorAll('.subsolapa'), function (b) {
      var activa = b.getAttribute('data-tipo') === tipo;
      b.classList.toggle('subsolapa--activa', activa);
      if (activa) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }

  function dibujar() {
    var tipo = estado.tipo;
    marcarSubsolapa(tipo);
    document.body.classList.toggle('modo-indicadores', tipo === 'indicadores' || tipo === 'informes');
    if (tipo === 'indicadores') { dibujarIndicadores(); return; }
    if (tipo === 'informes') { dibujarInformes(); return; }
    var e = estado.porTipo[tipo];
    var cargando = estado.sucursales === null;
    var sucursales = estado.sucursales || [];
    if (!sucursales.some(function (s) { return s.nombre === e.datos.sucursal; })) { e.datos.sucursal = ''; e.datos.asesor = ''; }
    precargarUltimo(e.datos);
    if (!sucursales.some(function (s) { return s.nombre === e.datos.sucursal; })) { e.datos.sucursal = ''; e.datos.asesor = ''; }

    $app.innerHTML = '<div class="hoja hoja--' + tipo + '">' + Vista.htmlDatos(tipo, sucursales, estado.listas) + Vista.htmlCheck(tipo, CATALOGO) + '</div>' +
      (tipo === 'agendamiento' ? '<section class="hoja visor" id="visor"></section>' : '');

    var selSucursal = $app.querySelector('select[name="sucursal"]');
    var selAsesor = $app.querySelector('select[name="asesor"]'); // no existe en Auditoría de OR
    if (cargando) {
      Array.prototype.forEach.call($app.querySelectorAll('.datos select'), function (sel) {
        sel.innerHTML = '<option value="" disabled selected>Cargando…</option>';
        sel.disabled = true;
      });
    } else if (e.datos.sucursal) {
      selSucursal.value = e.datos.sucursal;
      if (selAsesor) {
        selAsesor.innerHTML = Vista.opcionesAsesores(sucursales, e.datos.sucursal);
        var asesores = (sucursales.filter(function (s) { return s.nombre === e.datos.sucursal; })[0] || {}).asesores || [];
        if (asesores.indexOf(e.datos.asesor) >= 0) selAsesor.value = e.datos.asesor; else e.datos.asesor = '';
      }
    }
    CAMPOS_LIBRES.forEach(function (n) {
      var campo = $app.querySelector('[name="' + n + '"]');
      if (!campo || cargando && campo.tagName === 'SELECT') return;
      campo.value = e.datos[n] || '';
      // una opción que se desactivó en la hoja Listas ya no está en el desplegable
      if (campo.tagName === 'SELECT' && campo.value !== (e.datos[n] || '')) { campo.value = ''; e.datos[n] = ''; }
    });
    Array.prototype.forEach.call($app.querySelectorAll('.respuesta-texto'), function (t) {
      t.value = e.marcados[t.getAttribute('data-item')] || '';
    });
    dibujarFotos();
    dibujarAudio();

    Array.prototype.forEach.call($app.querySelectorAll('.respuesta'), function (r) {
      r.checked = e.marcados[r.getAttribute('data-item')] === r.value;
    });
    Array.prototype.forEach.call($app.querySelectorAll('.pregunta'), function (f) {
      f.classList.toggle('pregunta--respondida', !!e.marcados[f.getAttribute('data-item')]);
    });
    aplicarCondiciones();

    Array.prototype.forEach.call($app.querySelectorAll('.casillero'), function (c) {
      c.checked = !!e.marcados[c.getAttribute('data-item')];
      marcarCelda(c);
    });

    $guardar.textContent = e.editando ? 'GUARDAR CAMBIOS' : TEXTO_BOTON[tipo];
    aviso('edicion', e.editando ? htmlAviso('info', 'Estás editando el agendamiento de <b>' + Vista.esc(e.editando.cliente || '—') +
      '</b> cargado el ' + Vista.esc(Informes.fechaLinda(e.editando.fecha)) + '. Al guardar se actualiza esa misma fila.', 'cancelar-edicion', 'Cancelar edición') : null);
    actualizarProgreso();
    if (tipo === 'agendamiento') {
      dibujarVisor();
      if (!estado.visor.datos && !estado.visor.error) cargarVisor();
    }
  }

  // ───────── Audio de la llamada y visor de agendamientos ─────────

  var TIPOS_AUDIO = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg',
    oga: 'audio/ogg', wav: 'audio/wav', amr: 'audio/amr', '3gp': 'audio/3gpp', webm: 'audio/webm', wma: 'audio/x-ms-wma' };

  function dibujarAudio() {
    var caja = $app.querySelector('.audio__elegido');
    if (!caja) return;
    var e = estado.porTipo[estado.tipo];
    if (e.audio) {
      caja.innerHTML = '<div class="audio__item"><span class="audio__nombre">🎧 ' + Vista.esc(e.audio.nombre) + ' · ' + (e.audio.tamano / 1048576).toFixed(1) + ' MB</span>' +
        '<audio controls preload="metadata" src="' + e.audio.url + '"></audio>' +
        '<button type="button" class="ind-boton" data-quitar-audio="1">Quitar</button></div>';
    } else if (e.editando && /^https:\/\//.test(e.editando.audio || '')) {
      caja.innerHTML = '<p class="audio__actual">Este agendamiento ya tiene audio: <a href="' + Vista.esc(e.editando.audio) +
        '" target="_blank" rel="noopener">escuchar</a>. Si elegís otro, lo reemplaza.</p>';
    } else {
      caja.innerHTML = e.editando ? '<p class="audio__actual audio__actual--falta">Este agendamiento todavía no tiene audio.</p>' : '';
    }
  }

  function quitarAudio(e) {
    if (e.audio && e.audio.url) URL.revokeObjectURL(e.audio.url);
    e.audio = null;
  }

  function elegirAudio(e, archivo) {
    if (!archivo) return;
    var max = CATALOGO.agendamiento.audio.maxMb;
    if (archivo.size > max * 1048576) {
      aviso('validacion', htmlAviso('error', 'El audio pesa ' + (archivo.size / 1048576).toFixed(1) + ' MB: el máximo es ' + max + ' MB.'));
      return;
    }
    var ext = (archivo.name.split('.').pop() || '').toLowerCase();
    var tipo = /^audio\//.test(archivo.type) ? archivo.type : TIPOS_AUDIO[ext];
    if (!tipo) {
      aviso('validacion', htmlAviso('error', '«' + Vista.esc(archivo.name) + '» no parece un audio. Elegí un archivo mp3, m4a, ogg, opus, wav o aac.'));
      return;
    }
    var lector = new FileReader();
    lector.onload = function () {
      quitarAudio(e);
      e.audio = { nombre: archivo.name, tipo: tipo, datos: String(lector.result).split(',')[1], tamano: archivo.size, url: URL.createObjectURL(archivo) };
      aviso('validacion', null);
      dibujarAudio();
    };
    lector.onerror = function () { aviso('validacion', htmlAviso('error', 'No se pudo leer el audio.')); };
    lector.readAsDataURL(archivo);
  }

  function dibujarVisor() {
    var caja = document.getElementById('visor');
    if (!caja) return;
    var e = estado.porTipo.agendamiento;
    if (!estado.visor.mes) estado.visor.mes = mesActual();
    caja.innerHTML = Informes.htmlVisor(estado.visor, e.editando && e.editando.id);
  }

  var cargandoVisor = false;
  function cargarVisor() {
    var v = estado.visor;
    if (sinEndpoint || cargandoVisor) return;
    cargandoVisor = true;
    if (!v.mes) v.mes = mesActual();
    var mes = v.mes;
    enviar({ accion: 'registros', tipo: 'agendamiento', mes: mes, clave: leerClaveInd() }).then(function (r) {
      cargandoVisor = false;
      if (r && r.ok) { v.datos = r; v.mes = r.mes; v.error = ''; }
      else {
        var error = (r && r.error) || 'respuesta inválida';
        v.error = error === 'clave incorrecta' ? 'Para ver la lista hace falta la clave: ingresala en la solapa INDICADORES.'
          : error === 'accion desconocida' ? 'El Apps Script todavía no tiene la parte de informes: pegá Informes.gs y publicá una nueva versión.'
          : 'No se pudo leer la lista: ' + error + '.';
      }
      if (estado.tipo === 'agendamiento') dibujarVisor();
    }, function () {
      cargandoVisor = false;
      v.error = 'Sin conexión: no se pudo leer la lista de agendamientos.';
      if (estado.tipo === 'agendamiento') dibujarVisor();
    });
  }

  function editarAgendamiento(id) {
    var reg = ((estado.visor.datos && estado.visor.datos.registros) || []).filter(function (r) { return r.id === id; })[0];
    if (!reg) return;
    var e = estado.porTipo.agendamiento;
    quitarAudio(e);
    e.datos = Logica.datosDesdeValores(reg.valores);
    e.marcados = Logica.marcadosDesdeValores('agendamiento', reg.valores, CATALOGO);
    e.editando = { id: reg.id, fecha: reg.fecha, cliente: reg.valores['Cliente'] || '', audio: String(reg.valores['Audio'] || '').trim() };
    aviso('validacion', null);
    aviso('rechazo', null);
    dibujar();
    window.scrollTo(0, 0);
  }

  // Deja el agendamiento listo para cargar otro (conserva sucursal y asesor).
  function limpiarCheck(e) {
    e.marcados = {};
    e.fotos = [];
    quitarAudio(e);
    e.editando = null;
    CAMPOS_LIBRES.forEach(function (k) { delete e.datos[k]; });
  }

  function marcarCelda(casillero) {
    var celda = casillero.closest('label');
    if (celda) celda.classList.toggle('celda--ok', casillero.checked);
  }

  function actualizarProgreso() {
    var pr = Logica.progreso(estado.tipo, estado.porTipo[estado.tipo].marcados, CATALOGO);
    $progreso.textContent = pr.cuestionario ? pr.hechos + ' / ' + pr.total + ' respondidas' : Vista.textoProgreso(pr.hechos, pr.total);
  }

  // Preguntas condicionales: se muestran sólo si la pregunta de la que dependen tiene la respuesta indicada.
  function aplicarCondiciones() {
    var marcados = estado.porTipo[estado.tipo].marcados;
    // en orden de aparición: la pregunta de la que depende ya quedó resuelta (si está oculta, arrastra a esta)
    Array.prototype.forEach.call($app.querySelectorAll('[data-si-id]'), function (f) {
      var padre = $app.querySelector('.pregunta[data-item="' + f.getAttribute('data-si-id') + '"]');
      f.hidden = (padre && padre.hidden) || marcados[f.getAttribute('data-si-id')] !== f.getAttribute('data-si-valor');
      if (f.hidden) f.classList.remove('pregunta--error', 'observacion--error');
    });
  }

  // ───────── Fotos (Auditoría de OR) ─────────

  // Achica la foto a LADO_FOTO px y la pasa a JPEG: una foto de celular queda en ~300 KB.
  function comprimirFoto(archivo) {
    return new Promise(function (ok, mal) {
      var url = URL.createObjectURL(archivo);
      var img = new Image();
      img.onload = function () {
        var f = Math.min(1, LADO_FOTO / Math.max(img.naturalWidth, img.naturalHeight));
        var lienzo = document.createElement('canvas');
        lienzo.width = Math.round(img.naturalWidth * f);
        lienzo.height = Math.round(img.naturalHeight * f);
        lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
        URL.revokeObjectURL(url);
        var dataUrl = lienzo.toDataURL('image/jpeg', 0.75);
        ok({ nombre: archivo.name, tipo: 'image/jpeg', datos: dataUrl.split(',')[1], vista: dataUrl });
      };
      img.onerror = function () { URL.revokeObjectURL(url); mal(new Error('no se pudo leer ' + archivo.name)); };
      img.src = url;
    });
  }

  function dibujarFotos() {
    var lista = $app.querySelector('.fotos__lista');
    if (!lista) return;
    var fotos = estado.porTipo[estado.tipo].fotos;
    lista.innerHTML = fotos.map(function (f, i) {
      return '<div class="fotos__item"><img src="' + f.vista + '" alt="' + Vista.esc(f.nombre) + '">' +
        '<button type="button" class="fotos__quitar" data-quitar-foto="' + i + '" aria-label="Quitar ' + Vista.esc(f.nombre) + '">✕</button></div>';
    }).join('');
  }

  // ───────── Eventos ─────────

  $app.addEventListener('change', function (ev) {
    var el = ev.target;
    if (estado.tipo === 'informes') {
      var inf = estado.inf;
      if (el.id === 'inf-tipo') { inf.tipo = el.value; inf.datos = null; inf.sel = {}; dibujarInformes(); cargarRegistros(); }
      if (el.id === 'inf-mes') { inf.mes = el.value; inf.datos = null; inf.sel = {}; dibujarInformes(); cargarRegistros(); }
      if (el.id === 'inf-sucursal') { inf.sucursal = el.value; inf.sel = {}; dibujarInformes(); }
      if (el.classList.contains('inf-sel')) { inf.sel[el.getAttribute('data-id')] = el.checked; dibujarInformes(); }
      if (el.id === 'inf-todos') {
        inf.sel = {};
        if (el.checked) Informes.filtrar(inf.datos && inf.datos.registros, inf.sucursal).forEach(function (r) { inf.sel[r.id] = true; });
        dibujarInformes();
      }
      return;
    }
    if (estado.tipo === 'indicadores') {
      if (el.id === 'ind-mes') { estado.ind.mes = el.value; estado.ind.datos = null; estado.ind.firma = ''; dibujarIndicadores(); cargarIndicadores(); }
      if (el.id === 'ind-sucursal') { estado.ind.sucursal = el.value; dibujarIndicadores(); }
      return;
    }
    var e = estado.porTipo[estado.tipo];
    if (el.classList.contains('casillero')) {
      e.marcados[el.getAttribute('data-item')] = el.checked;
      marcarCelda(el);
      actualizarProgreso();
      return;
    }
    if (el.classList.contains('respuesta')) {
      e.marcados[el.getAttribute('data-item')] = el.value;
      aviso('validacion', null);
      var fs = el.closest('.pregunta');
      fs.classList.add('pregunta--respondida');
      fs.classList.remove('pregunta--error');
      aplicarCondiciones();
      actualizarProgreso();
      return;
    }
    if (el.id === 'visor-mes') { estado.visor.mes = el.value; estado.visor.datos = null; estado.visor.error = ''; dibujarVisor(); cargarVisor(); return; }
    if (el.id === 'visor-sin-audio') { estado.visor.sinAudio = el.checked; dibujarVisor(); return; }
    if (el.classList.contains('audio__input')) {
      elegirAudio(e, el.files && el.files[0]);
      el.value = '';
      return;
    }
    if (el.classList.contains('fotos__input')) {
      var max = CATALOGO[estado.tipo].fotos.max;
      var archivos = Array.prototype.slice.call(el.files || [], 0, Math.max(0, max - e.fotos.length));
      if ((el.files || []).length > archivos.length) aviso('validacion', htmlAviso('error', 'Se pueden adjuntar hasta ' + max + ' fotos.'));
      el.value = '';
      Promise.all(archivos.map(comprimirFoto)).then(function (nuevas) {
        e.fotos = e.fotos.concat(nuevas);
        dibujarFotos();
      }, function (err) { aviso('validacion', htmlAviso('error', Vista.esc(err.message))); });
      return;
    }
    if (el.name === 'sucursal') {
      e.datos.sucursal = el.value;
      e.datos.asesor = '';
      var selA = $app.querySelector('select[name="asesor"]');
      if (selA) selA.innerHTML = Vista.opcionesAsesores(estado.sucursales || [], el.value);
      escribirLS('posventa_ultimo', { sucursal: e.datos.sucursal, asesor: '' });
    } else if (el.name === 'asesor') {
      e.datos.asesor = el.value;
      escribirLS('posventa_ultimo', { sucursal: e.datos.sucursal, asesor: e.datos.asesor });
    } else if (el.name) {
      e.datos[el.name] = el.value;
    }
    var campo = el.closest('.campo');
    if (campo) campo.classList.remove('campo--error');
  });

  $app.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.classList.contains('respuesta-texto')) {
      estado.porTipo[estado.tipo].marcados[el.getAttribute('data-item')] = el.value;
      el.closest('.observacion').classList.remove('observacion--error');
      return;
    }
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'file' && el.name) {
      estado.porTipo[estado.tipo].datos[el.name] = el.value;
    }
  });

  $app.addEventListener('click', function (ev) {
    if (ev.target.id === 'ind-actualizar') { cargarIndicadores(); return; }
    if (ev.target.id === 'inf-buscar') { cargarRegistros(); return; }
    if (ev.target.id === 'inf-mensual-pdf') { descargarMensual(ev.target); return; }
    if (ev.target.id === 'inf-descargar') {
      var regs = Informes.filtrar(estado.inf.datos && estado.inf.datos.registros, estado.inf.sucursal);
      descargarInformes(regs.filter(function (r) { return estado.inf.sel[r.id]; }), ev.target);
      return;
    }
    var idPdf = ev.target.getAttribute && ev.target.getAttribute('data-inf-pdf');
    if (idPdf) {
      descargarInformes(((estado.inf.datos && estado.inf.datos.registros) || []).filter(function (r) { return r.id === idPdf; }), ev.target);
      return;
    }
    if (ev.target.id === 'ind-pdf') { descargarPdf(); return; }
    if (ev.target.id === 'visor-actualizar') { estado.visor.error = ''; cargarVisor(); return; }
    var idEditar = ev.target.getAttribute && ev.target.getAttribute('data-editar');
    if (idEditar) { editarAgendamiento(idEditar); return; }
    if (ev.target.getAttribute && ev.target.getAttribute('data-quitar-audio')) { quitarAudio(estado.porTipo[estado.tipo]); dibujarAudio(); return; }
    var i = ev.target.getAttribute && ev.target.getAttribute('data-quitar-foto');
    if (i === null || i === undefined) return;
    estado.porTipo[estado.tipo].fotos.splice(Number(i), 1);
    dibujarFotos();
  });

  Array.prototype.forEach.call(document.querySelectorAll('.subsolapa'), function (b) {
    b.addEventListener('click', function () { location.hash = b.getAttribute('data-tipo'); });
  });

  window.addEventListener('hashchange', function () {
    estado.tipo = tipoDesdeHash();
    aviso('validacion', null);
    dibujar();
    if (estado.tipo === 'indicadores') cargarIndicadores();
    if (estado.tipo === 'informes') cargarRegistros();
  });

  // ───────── Indicadores ─────────

  function leerClaveInd() { try { return localStorage.getItem(CLAVE_IND) || ''; } catch (e) { return ''; } }
  function guardarClaveInd(v) { try { if (v) localStorage.setItem(CLAVE_IND, v); else localStorage.removeItem(CLAVE_IND); } catch (e) { /* sin almacenamiento */ } }
  function mesActual() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1);
  }

  function dibujarIndicadores() {
    var ind = estado.ind;
    if (!ind.mes) ind.mes = mesActual();
    var titulo = '<h2 class="pestana">INDICADORES</h2>';
    if (sinEndpoint) {
      $app.innerHTML = '<div class="hoja hoja--indicadores">' + titulo + '<p class="ind-nada">Falta configurar la URL del Apps Script.</p></div>';
      return;
    }
    if (ind.pideClave) { dibujarFormClave(titulo); return; }
    var filtros = { mes: ind.mes, sucursal: ind.sucursal };
    var extra = (estado.sucursales || []).map(function (s) { return s.nombre; });
    $app.innerHTML = '<div class="hoja hoja--indicadores">' + titulo + Indicadores.htmlControles(ind.datos, filtros, extra) +
      (ind.datos ? Indicadores.htmlContenido(ind.datos, filtros) : '<p class="ind-nada">Cargando indicadores…</p>') + '</div>';
  }

  // La clave sólo se pide si el Apps Script la exige (celda "Clave de indicadores" de la hoja Ajustes con algo escrito).
  // Vale para INDICADORES e INFORMES.
  function dibujarFormClave(titulo) {
    $app.innerHTML = '<div class="hoja hoja--indicadores">' + titulo +
      '<form class="ind-clave" id="ind-clave"><p>Ingresá la clave de indicadores. Está en la pestaña <b>Ajustes</b> del Sheet; se pide una sola vez en este dispositivo.</p>' +
      '<label class="campo"><span>Clave</span><input type="password" id="ind-clave-valor" autocomplete="off" required></label>' +
      '<button type="submit" class="ind-boton ind-boton--rojo">Entrar</button>' +
      (estado.ind.error ? '<p class="ind-error">' + Vista.esc(estado.ind.error) + '</p>' : '') + '</form></div>';
    var campo = document.getElementById('ind-clave-valor');
    if (campo) campo.focus();
  }

  var cargandoInd = false;
  function cargarIndicadores() {
    var ind = estado.ind;
    if (sinEndpoint || cargandoInd || (ind.pideClave && !leerClaveInd())) return;
    cargandoInd = true;
    enviar({ accion: 'indicadores', clave: leerClaveInd(), mes: ind.mes || mesActual() }).then(function (r) {
      cargandoInd = false;
      if (r && r.ok) {
        aviso('ind', null);
        ind.error = '';
        ind.pideClave = false;
        var firma = JSON.stringify([r.mes, r.meses, r.checks]);
        var cambio = firma !== ind.firma;
        ind.datos = r;
        ind.firma = firma;
        ind.mes = r.mes;
        if (estado.tipo !== 'indicadores') return;
        if (cambio) dibujarIndicadores();
        else {
          var hora = $app.querySelector('.ind-actualizado');
          if (hora) hora.textContent = 'Actualizado ' + new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) + ' · se actualiza solo cada minuto';
        }
        return;
      }
      var error = (r && r.error) || 'respuesta inválida';
      if (error === 'clave incorrecta') {
        var habiaClave = !!leerClaveInd();
        guardarClaveInd('');
        ind.pideClave = true;
        ind.datos = null;
        ind.firma = '';
        ind.error = habiaClave ? 'Clave incorrecta. Revisala en la pestaña Ajustes del Sheet.' : '';
      } else if (error === 'accion desconocida') {
        aviso('ind', htmlAviso('error', 'El Apps Script todavía no tiene la parte de indicadores: pegá Indicadores.gs y publicá una nueva versión.'));
      } else {
        aviso('ind', htmlAviso('error', 'No se pudieron leer los indicadores: ' + Vista.esc(error) + '.'));
      }
      if (estado.tipo === 'indicadores') dibujarIndicadores();
    }, function () {
      cargandoInd = false;
      aviso('ind', htmlAviso('error', 'Sin conexión: no se pudieron actualizar los indicadores.', 'reintentar-ind', 'Reintentar'));
    });
  }

  var cargaPdf = null;
  function cargarGeneradorPdf() {
    if (window.html2pdf) return Promise.resolve(window.html2pdf);
    if (cargaPdf) return cargaPdf;
    cargaPdf = new Promise(function (ok, mal) {
      var s = document.createElement('script');
      s.src = HTML2PDF.src;
      s.integrity = HTML2PDF.integridad;
      s.crossOrigin = 'anonymous';
      s.referrerPolicy = 'no-referrer';
      s.onload = function () { if (window.html2pdf) ok(window.html2pdf); else { cargaPdf = null; mal(new Error('sin generador')); } };
      s.onerror = function () { cargaPdf = null; mal(new Error('sin generador')); };
      document.head.appendChild(s);
    });
    return cargaPdf;
  }

  function descargarPdf() {
    var ind = estado.ind;
    if (!ind.datos) return;
    var boton = document.getElementById('ind-pdf');
    boton.disabled = true;
    boton.textContent = 'Generando PDF…';
    var filtros = { mes: ind.datos.mes, sucursal: ind.sucursal };
    var caja = document.createElement('div');
    caja.className = 'informe-caja';
    caja.innerHTML = Indicadores.htmlInforme(ind.datos, filtros, new Date().toISOString());
    document.body.appendChild(caja);
    var logo = caja.querySelector('img');
    var logoListo = logo.complete ? Promise.resolve() : new Promise(function (ok) { logo.onload = ok; logo.onerror = ok; });
    var nombre = 'Indicadores Posventa Kyoto - ' + (ind.sucursal || 'Todas las sucursales') + ' - ' + Indicadores.nombreMes(ind.datos.mes) + '.pdf';
    Promise.all([cargarGeneradorPdf(), logoListo]).then(function (r) {
      return r[0]().set({
        margin: [8, 8, 10, 8],
        filename: nombre,
        image: { type: 'jpeg', quality: 0.85 },
        html2canvas: { scale: 1.6, backgroundColor: '#ffffff', useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.ind-tarjetas', '.ind-obs__item', '.ind-analisis__item', '.seccion__titulo', '.informe__cabecera'] }
      }).from(caja.firstChild).save();
    }).then(function () {
      aviso('ind', null);
    }, function () {
      aviso('ind', htmlAviso('error', 'No se pudo generar el PDF (¿sin conexión?). Probá de nuevo con señal.'));
    }).then(function () {
      if (caja.parentNode) caja.parentNode.removeChild(caja);
      var b = document.getElementById('ind-pdf');
      if (b) { b.disabled = false; b.textContent = 'Descargar PDF'; }
    });
  }

  $app.addEventListener('submit', function (ev) {
    if (ev.target.id !== 'ind-clave') return;
    ev.preventDefault();
    var v = document.getElementById('ind-clave-valor').value.trim();
    if (!v) return;
    guardarClaveInd(v);
    estado.ind.pideClave = false;
    estado.ind.error = '';
    dibujar();
    if (estado.tipo === 'indicadores') cargarIndicadores();
    if (estado.tipo === 'informes') cargarRegistros();
  });

  // ───────── Informes (un PDF por check guardado) ─────────

  function dibujarInformes() {
    var inf = estado.inf;
    if (!inf.mes) inf.mes = mesActual();
    var titulo = '<h2 class="pestana">INFORMES</h2>';
    if (sinEndpoint) {
      $app.innerHTML = '<div class="hoja hoja--indicadores">' + titulo + '<p class="ind-nada">Falta configurar la URL del Apps Script.</p></div>';
      return;
    }
    if (estado.ind.pideClave) { dibujarFormClave(titulo); return; }
    var sucursales = (estado.sucursales || []).map(function (s) { return s.nombre; });
    ((inf.datos && inf.datos.registros) || []).forEach(function (r) {
      var s = r.valores.Sucursal;
      if (s && sucursales.indexOf(s) < 0) sucursales.push(s);
    });
    var filtros = { tipo: inf.tipo, mes: inf.mes, sucursal: inf.sucursal };
    if (inf.tipo === 'mensual') {
      $app.innerHTML = '<div class="hoja hoja--indicadores">' + titulo +
        '<p class="check__intro">Informe general del mes para enviar por correo: los indicadores de todas las sucursales y una página por sucursal con lo que se cumplió y lo que más se repitió sin cumplir.</p>' +
        Informes.htmlControles(filtros, inf.datos, []) +
        (inf.datos
          ? '<div class="inf-barra"><button type="button" id="inf-mensual-pdf" class="ind-boton ind-boton--rojo">Descargar informe general (PDF)</button>' +
            '<span class="inf-ayuda">Abajo, la vista previa de lo que va a tener el PDF.</span></div>' +
            '<div class="mensual-vista">' + Indicadores.htmlInformeMensual(inf.datos, sucursalesConfig()) + '</div>'
          : '<p class="ind-nada">Cargando indicadores del mes…</p>') + '</div>';
      return;
    }
    $app.innerHTML = '<div class="hoja hoja--indicadores">' + titulo +
      '<p class="check__intro">Elegí el tipo de check y el mes. Podés bajar un informe con su botón PDF, o tildar varios y descargarlos juntos.</p>' +
      Informes.htmlControles(filtros, inf.datos, sucursales.sort()) + Informes.htmlLista(inf.datos, filtros, inf.sel, CATALOGO) + '</div>';
  }

  var cargandoInf = false;
  function cargarRegistros() {
    var inf = estado.inf;
    if (sinEndpoint || cargandoInf || (estado.ind.pideClave && !leerClaveInd())) return;
    cargandoInf = true;
    var pedido = { tipo: inf.tipo, mes: inf.mes || mesActual() };
    // el informe general del mes usa el mismo resumen que INDICADORES
    var accion = pedido.tipo === 'mensual' ? { accion: 'indicadores', mes: pedido.mes, clave: leerClaveInd() }
      : { accion: 'registros', tipo: pedido.tipo, mes: pedido.mes, clave: leerClaveInd() };
    enviar(accion).then(function (r) {
      cargandoInf = false;
      if (inf.tipo !== pedido.tipo) return; // cambiaron el tipo mientras se cargaba
      if (r && r.ok) {
        aviso('ind', null);
        estado.ind.pideClave = false;
        inf.datos = r;
        inf.mes = r.mes;
        var ids = {};
        (r.registros || []).forEach(function (x) { ids[x.id] = true; });
        Object.keys(inf.sel).forEach(function (id) { if (!ids[id]) delete inf.sel[id]; });
      } else {
        var error = (r && r.error) || 'respuesta inválida';
        if (error === 'clave incorrecta') {
          var habiaClave = !!leerClaveInd();
          guardarClaveInd('');
          estado.ind.pideClave = true;
          estado.ind.error = habiaClave ? 'Clave incorrecta. Revisala en la pestaña Ajustes del Sheet.' : '';
        } else if (error === 'accion desconocida') {
          aviso('ind', htmlAviso('error', 'El Apps Script todavía no tiene la parte de informes: pegá Informes.gs y Guardar.gs y publicá una nueva versión.'));
        } else {
          aviso('ind', htmlAviso('error', 'No se pudieron leer los checks guardados: ' + Vista.esc(error) + '.'));
        }
      }
      if (estado.tipo === 'informes') dibujarInformes();
    }, function () {
      cargandoInf = false;
      aviso('ind', htmlAviso('error', 'Sin conexión: no se pudieron leer los checks guardados.', 'reintentar-inf', 'Reintentar'));
    });
  }

  function sucursalesConfig() {
    return (estado.sucursales || []).map(function (s) { return s.nombre; });
  }

  function logoDataUrl() {
    return fetch('img/logo-nissan-kyoto.png').then(function (r) { return r.blob(); }).then(function (b) {
      return new Promise(function (ok) { var fr = new FileReader(); fr.onload = function () { ok(fr.result); }; fr.readAsDataURL(b); });
    }).catch(function () { return null; });
  }

  // Pie de página en cada hoja del PDF: línea roja, logo, texto y número de página.
  function agregarPie(pdf, texto, logo) {
    var n = pdf.internal.getNumberOfPages();
    var ancho = pdf.internal.pageSize.getWidth();
    var alto = pdf.internal.pageSize.getHeight();
    for (var i = 1; i <= n; i++) {
      pdf.setPage(i);
      pdf.setDrawColor(195, 0, 47);
      pdf.setLineWidth(0.5);
      pdf.line(8, alto - 12, ancho - 8, alto - 12);
      if (logo) pdf.addImage(logo, 'PNG', 8, alto - 10.5, 20, 7);
      pdf.setFontSize(8);
      pdf.setTextColor(90, 86, 87);
      pdf.text(texto, logo ? 31 : 8, alto - 6);
      pdf.text('Página ' + i + ' de ' + n, ancho - 8, alto - 6, { align: 'right' });
    }
  }

  function descargarMensual(boton) {
    var datos = estado.inf.datos;
    if (!datos || !datos.checks) return;
    boton.disabled = true;
    boton.textContent = 'Generando PDF…';
    var caja = document.createElement('div');
    caja.className = 'informe-caja informe-caja--vertical';
    caja.innerHTML = Indicadores.htmlInformeMensual(datos, sucursalesConfig(), new Date().toISOString());
    document.body.appendChild(caja);
    var titulo = 'Informe de ' + Indicadores.nombreMes(datos.mes);
    Promise.all([cargarGeneradorPdf(), esperarImagenes(caja), logoDataUrl()]).then(function (r) {
      return r[0]().set({
        margin: [8, 8, 16, 8],
        filename: 'Informe general Posventa Kyoto - ' + Indicadores.nombreMes(datos.mes) + '.pdf',
        image: { type: 'jpeg', quality: 0.8 }, // liviano para mandarlo por correo
        html2canvas: { scale: 1.5, backgroundColor: '#ffffff', useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['.ind-tarjetas', 'tr', '.mensual__control', '.mensual__encabezado', '.informe__cabecera'] }
      }).from(caja.firstChild).toPdf().get('pdf').then(function (pdf) {
        agregarPie(pdf, 'Kyoto Automotores · Concesionario Oficial Nissan · Posventa · ' + titulo, r[2]);
      }).save();
    }).then(function () {
      aviso('ind', null);
    }, function () {
      aviso('ind', htmlAviso('error', 'No se pudo generar el PDF (¿sin conexión?). Probá de nuevo con señal.'));
    }).then(function () {
      if (caja.parentNode) caja.parentNode.removeChild(caja);
      boton.disabled = false;
      boton.textContent = 'Descargar informe general (PDF)';
    });
  }

  function esperarImagenes(caja) {
    return Promise.all(Array.prototype.map.call(caja.querySelectorAll('img'), function (img) {
      return img.complete ? Promise.resolve() : new Promise(function (ok) { img.onload = ok; img.onerror = ok; });
    }));
  }

  // Un PDF con uno o varios informes: cada check arranca en página nueva (A4 vertical).
  function descargarInformes(regs, boton) {
    var inf = estado.inf;
    if (!regs.length) return;
    if (regs.length > MAX_INFORMES) {
      aviso('ind', htmlAviso('error', 'Elegí hasta ' + MAX_INFORMES + ' checks por PDF (hay ' + regs.length + ' seleccionados).'));
      return;
    }
    var textoBoton = boton.textContent;
    boton.disabled = true;
    boton.textContent = 'Generando PDF…';
    var emitido = new Date();
    var dos = function (n) { return (n < 10 ? '0' : '') + n; };
    var emitidoTxt = emitido.getFullYear() + '-' + dos(emitido.getMonth() + 1) + '-' + dos(emitido.getDate()) + ' ' + dos(emitido.getHours()) + ':' + dos(emitido.getMinutes());
    var caja = document.createElement('div');
    caja.className = 'informe-caja informe-caja--vertical';
    caja.innerHTML = regs.map(function (r) { return Informes.htmlRegistro(inf.tipo, r, CATALOGO, Vista, emitidoTxt); }).join('');
    document.body.appendChild(caja);
    var opciones = {
      margin: [8, 8, 10, 8],
      filename: Informes.nombreArchivo(inf.tipo, regs, inf.mes),
      image: { type: 'jpeg', quality: 0.85 },
      html2canvas: { scale: 1.6, backgroundColor: '#ffffff', useCORS: true },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak: { mode: ['css', 'legacy'], avoid: ['.grilla--fila', '.ofrecemos', '.postentrega', '.pregunta', '.protocolo__item',
        '.observacion', '.observaciones', '.fotos', '.registro__resumen', '.informe__cabecera', '.seccion__titulo'] }
    };
    Promise.all([cargarGeneradorPdf(), esperarImagenes(caja)]).then(function (r) {
      var hojas = Array.prototype.slice.call(caja.children);
      // cada informe por separado (una imagen por informe) y todos en el mismo PDF
      var trabajo = r[0]().set(opciones).from(hojas[0]).toPdf();
      hojas.slice(1).forEach(function (h) {
        trabajo = trabajo.get('pdf').then(function (pdf) { pdf.addPage(); }).from(h).toContainer().toCanvas().toPdf();
      });
      return trabajo.save();
    }).then(function () {
      aviso('ind', null);
    }, function () {
      aviso('ind', htmlAviso('error', 'No se pudo generar el PDF (¿sin conexión?). Probá de nuevo con señal.'));
    }).then(function () {
      if (caja.parentNode) caja.parentNode.removeChild(caja);
      boton.disabled = false;
      boton.textContent = textoBoton;
    });
  }

  $avisos.addEventListener('click', function (ev) {
    var accion = ev.target.getAttribute && ev.target.getAttribute('data-accion');
    if (accion === 'reintentar-config') { aviso('config', null); estado.sucursales = null; dibujar(); cargarConfig(); }
    if (accion === 'reintentar-pendientes') enviarCola();
    if (accion === 'reintentar-ind') { aviso('ind', null); cargarIndicadores(); }
    if (accion === 'reintentar-inf') { aviso('ind', null); cargarRegistros(); }
    if (accion === 'cancelar-edicion') { limpiarCheck(estado.porTipo[estado.tipo]); aviso('validacion', null); aviso('rechazo', null); dibujar(); }
  });

  // ───────── Guardar, cola sin conexión y confirmación ─────────

  var sinEndpoint = !ENDPOINT || ENDPOINT === MARCADOR;
  var cola = Logica.crearCola({
    getItem: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    setItem: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
  });
  var cadena = Promise.resolve();

  function enviar(p) {
    return fetch(ENDPOINT, { method: 'POST', body: JSON.stringify(p) }).then(function (r) { return r.json(); });
  }

  // Los envíos van de a uno (encadenados) para no mandar dos veces el mismo check a la vez.
  function enviarCola() {
    if (sinEndpoint) return Promise.resolve(null);
    cadena = cadena.then(function () {
      return Logica.enviarPendientes(cola, enviar);
    }).then(function (res) {
      if (res.rechazados.length) {
        aviso('rechazo', htmlAviso('error', 'El Sheet rechazó un check: ' + Vista.esc(res.rechazados[0].error) + '. Revisá los datos y volvé a guardar.'));
      }
      mostrarPendientes();
      return res;
    }, function (err) {
      console.warn('Posventa: falló el envío', err);
      mostrarPendientes();
      return null;
    });
    return cadena;
  }

  function mostrarPendientes() {
    var n = cola.tamano();
    aviso('pendientes', n ? htmlAviso('info', n + (n === 1 ? ' check pendiente' : ' checks pendientes') + ' de envío (sin conexión).', 'reintentar-pendientes', 'Reintentar') : null);
  }

  function marcarErrores(tipo, datos) {
    var primero = null;
    Logica.REQUERIDOS[tipo].forEach(function (k) {
      var vacio = !String(datos[k] || '').trim();
      var malo = vacio || (k === 'patente' && !Logica.patenteValida(datos[k]));
      var campo = $app.querySelector('[name="' + k + '"]');
      if (!campo) return;
      campo.closest('.campo').classList.toggle('campo--error', malo);
      if (malo && !primero) primero = campo;
    });
    Array.prototype.forEach.call($app.querySelectorAll('.pregunta[data-obligatoria]'), function (f) {
      var falta = !f.hidden && !estado.porTipo[tipo].marcados[f.getAttribute('data-item')];
      f.classList.toggle('pregunta--error', falta);
      if (falta && !primero) primero = f.querySelector('.respuesta');
    });
    Array.prototype.forEach.call($app.querySelectorAll('.observacion[data-obligatoria]'), function (f) {
      var falta = !f.hidden && !String(estado.porTipo[tipo].marcados[f.getAttribute('data-item')] || '').trim();
      f.classList.toggle('observacion--error', falta);
      if (falta && !primero) primero = f.querySelector('.respuesta-texto');
    });
    if (primero) primero.focus();
  }

  var $confirmacion = document.querySelector('.confirmacion');
  function mostrarConfirmacion(pendiente, hoja, pct, editado) {
    $confirmacion.classList.toggle('confirmacion--pendiente', pendiente);
    $confirmacion.querySelector('.confirmacion__icono').textContent = pendiente ? '!' : '✓';
    $confirmacion.querySelector('.confirmacion__titulo').textContent = pendiente ? 'Guardado en esta tablet' : editado ? 'Cambios guardados ✓' : 'Guardado ✓';
    $confirmacion.querySelector('.confirmacion__texto').textContent = pendiente
      ? 'Se enviará solo cuando vuelva la conexión.'
      : 'En la hoja ' + hoja + ' · ' + pct + ' % de cumplimiento.';
    $confirmacion.hidden = false;
    document.getElementById('cargar-otro').focus();
  }

  $guardar.addEventListener('click', function () {
    var tipo = estado.tipo;
    if (tipo === 'indicadores' || tipo === 'informes') return;
    var e = estado.porTipo[tipo];
    aviso('rechazo', null);
    var errores = Logica.validarDatos(tipo, e.datos).concat(Logica.validarRespuestas(tipo, e.marcados, CATALOGO));
    if (errores.length) {
      aviso('validacion', htmlAviso('error', 'Faltan datos para guardar:<ul>' + errores.map(function (x) { return '<li>' + Vista.esc(x) + '</li>'; }).join('') + '</ul>'));
      marcarErrores(tipo, e.datos);
      return;
    }
    aviso('validacion', null);
    var payload = Logica.construirPayload(tipo, e.datos, e.marcados, CATALOGO, Logica.nuevoId(), new Date(), e.fotos);
    if (e.audio) payload.audio = { nombre: e.audio.nombre, tipo: e.audio.tipo, datos: e.audio.datos };
    if (e.editando) { payload.idEnvio = e.editando.id; payload.editar = true; }
    // El audio y las ediciones van directo (no a la cola sin conexión): el audio no entra en la memoria de la tablet.
    var directo = !!payload.audio || !!payload.editar;
    if (!directo) cola.agregar(payload);
    if (e.datos.asesor) escribirLS('posventa_ultimo', { sucursal: e.datos.sucursal, asesor: e.datos.asesor });
    $guardar.disabled = true;
    $guardar.textContent = payload.audio ? 'SUBIENDO AUDIO…' : 'GUARDANDO…';
    function listo() {
      $guardar.disabled = false;
      $guardar.textContent = estado.porTipo[estado.tipo].editando ? 'GUARDAR CAMBIOS' : TEXTO_BOTON[estado.tipo];
    }
    var enCola = !directo && cola.listar().some(function (p) { return p.idEnvio === payload.idEnvio; });
    if (!enCola) {
      // Con fotos o audio puede no entrar en la memoria de la tablet: se manda directo y, sin conexión, no se pierde lo cargado.
      enviar(payload).then(function (r) {
        listo();
        // un Apps Script sin la parte de audio/edición responde ok pero no confirma lo nuevo
        var faltaScript = r && r.ok && ((payload.editar && !r.editado) || (payload.audio && !r.audio));
        if (faltaScript) {
          aviso('rechazo', htmlAviso('error', (payload.editar ? 'La edición' : 'El audio') + ' no se guardó: el Apps Script está desactualizado. ' +
            'Pegá Hojas.gs y Guardar.gs nuevos y publicá una Nueva versión.'));
        } else if (r && r.ok) {
          if (tipo === 'agendamiento') { estado.visor.datos = null; estado.visor.error = ''; }
          mostrarConfirmacion(false, CATALOGO[tipo].hoja, Logica.porcentaje(payload.items), !!payload.editar);
        } else aviso('rechazo', htmlAviso('error', 'El Sheet rechazó el envío: ' + Vista.esc((r && r.error) || 'respuesta inválida') + '.'));
      }, function () {
        listo();
        aviso('rechazo', htmlAviso('error', 'Sin conexión: ' + (payload.audio ? 'el audio' : payload.editar ? 'la edición' : 'con las fotos el check') +
          ' no se pudo mandar. Volvé a guardar cuando haya señal (no se borró nada).'));
      });
      return;
    }
    enviarCola().then(function (res) {
      listo();
      var rechazado = res && res.rechazados.some(function (r) { return r.idEnvio === payload.idEnvio; });
      if (rechazado) return; // el aviso de rechazo ya está a la vista y el formulario queda como estaba
      var pendiente = cola.listar().some(function (p) { return p.idEnvio === payload.idEnvio; });
      if (tipo === 'agendamiento' && !pendiente) { estado.visor.datos = null; estado.visor.error = ''; }
      mostrarConfirmacion(pendiente, CATALOGO[tipo].hoja, Logica.porcentaje(payload.items));
    });
  });

  // Cargar otro: limpia el check actual y conserva sucursal y asesor.
  document.getElementById('cargar-otro').addEventListener('click', function () {
    var e = estado.porTipo[estado.tipo];
    limpiarCheck(e);
    if (e.datos.asesor) escribirLS('posventa_ultimo', { sucursal: e.datos.sucursal, asesor: e.datos.asesor });
    $confirmacion.hidden = true;
    dibujar();
    window.scrollTo(0, 0);
  });

  if (sinEndpoint) {
    aviso('endpoint', htmlAviso('error', 'Falta configurar la URL del Apps Script (js/config.js).'));
  }
  window.addEventListener('online', enviarCola);
  setInterval(enviarCola, 60000);
  // Indicadores en vivo: se vuelven a pedir cada minuto mientras la solapa está a la vista.
  setInterval(function () { if (estado.tipo === 'indicadores' && !document.hidden) cargarIndicadores(); }, 60000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && estado.tipo === 'indicadores') cargarIndicadores();
  });

  // ───────── Inicio ─────────

  estado.tipo = tipoDesdeHash();
  dibujar();
  if (estado.tipo === 'indicadores') cargarIndicadores();
  if (estado.tipo === 'informes') cargarRegistros();
  if (sinEndpoint) $guardar.disabled = true;
  cargarConfig();
  mostrarPendientes();
  enviarCola();
})();
