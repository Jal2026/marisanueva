// =====================================================
// PAGE CODE — Marisa en los medios v1.1.0 — 03/12/2026
// v1.1.0: campo orden (número) del CMS: en cada sección salen primero las piezas con
//         orden, de menor a mayor (top de Marisa); el resto, por fecha como antes
// v1.0.0: secciones Prensa y Articulista con el custom element mg-prensa v1.0.0
//         (datos de la colección CMS "Prensa"); enlace ?pieza=PR005 abre esa pieza
// -----------------------------------------------------
// Archivo:   src/pages/Marisa en los medios.yrzmu.js
// Elementos: Custom Element · ID: prensa      · Tag: mg-prensa
//            Custom Element · ID: articulista · Tag: mg-prensa
//            Source de los dos: Velo file → public/custom-elements/mg-prensa.js
// Datos:     CMS "Prensa" (Prensa)
//            codigo, seccion ('prensa' | 'articulista'), medio, titular, fecha,
//            precisionFecha ('dia' | 'mes' | 'anio'), entradilla, enlace,
//            portada (imagen), paginas (galería), visible, orden (número · 1 = primera)
// =====================================================

import wixData from 'wix-data';
import wixLocationFrontend from 'wix-location-frontend';
import wixWindowFrontend from 'wix-window-frontend';

const TAG = '[Marisa en los medios v1.1.0]';
const COL = 'Prensa';
const PARAM = 'pieza';
const SECCIONES = { prensa: '#prensa', articulista: '#articulista' };

const LABELS = {
  es: {
    more: 'Ver más',
    open: 'Leer',
    close: 'Cerrar',
    prevItem: 'Anterior',
    nextItem: 'Siguiente',
    read: 'Leer en el medio',
    page: 'Página',
    of: 'de',
    pages: 'págs.',
    zoomIn: 'Ampliar',
    zoomOut: 'Reducir'
  },
  en: {
    more: 'See more',
    open: 'Read',
    close: 'Close',
    prevItem: 'Previous',
    nextItem: 'Next',
    read: 'Read the original',
    page: 'Page',
    of: 'of',
    pages: 'pp.',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out'
  }
};

$w.onReady(async function () {
  const lang = wixWindowFrontend.multilingual.currentLanguage || 'es';
  const labels = LABELS[lang] || LABELS.es;

  // Solo se usan los elementos que existen en la página
  const els = {};
  Object.keys(SECCIONES).forEach(sec => {
    try {
      const el = $w(SECCIONES[sec]);
      if (el && typeof el.setAttribute === 'function') els[sec] = el;
    } catch (err) {
      console.warn(TAG, `No está el elemento ${SECCIONES[sec]}`);
    }
  });
  if (!Object.keys(els).length) {
    console.error(TAG, 'No hay ningún custom element mg-prensa con ID prensa o articulista');
    return;
  }

  Object.values(els).forEach(el => el.setAttribute('config', JSON.stringify({ labels })));

  try {
    const res = await wixData.query(COL).ne('visible', false).limit(1000).find();
    const piezas = res.items.slice().sort(porOrden);
    const pieza = limpio(wixLocationFrontend.query[PARAM]);

    Object.keys(els).forEach(sec => {
      const items = piezas.filter(p => limpio(p.seccion).toLowerCase() === sec).map(p => item(p, lang)).filter(Boolean);
      els[sec].setAttribute('items', JSON.stringify(items));
      els[sec].seoMarkup = seo(items);
      if (pieza && items.some(it => it.id === pieza)) els[sec].setAttribute('abrir', pieza);
    });
  } catch (err) {
    console.error(TAG, 'Error cargando la colección Prensa:', err);
  }
});

// Ficha del CMS → item del widget
function item(p, lang) {
  const portada = limpio(p.portada);
  const paginas = Array.isArray(p.paginas) ? p.paginas.map(g => limpio(g && g.src)).filter(Boolean) : [];
  if (!portada && !paginas.length) return null;
  return {
    id: limpio(p.codigo) || p._id,
    cover: portada || paginas[0],
    pages: paginas,
    medium: limpio(p.medio),
    title: limpio(p.titular),
    date: fechaTexto(p.fecha, limpio(p.precisionFecha), lang),
    text: limpio(p.entradilla),
    link: limpio(p.enlace)
  };
}

// Destacadas primero (orden 1, 2, 3…); el resto, por fecha
function porOrden(a, b) {
  const oa = orden(a.orden), ob = orden(b.orden);
  if (oa && ob) return (oa - ob) || porFecha(a, b);
  if (oa || ob) return oa ? -1 : 1;
  return porFecha(a, b);
}

// Número de orden válido (> 0) o 0 si está vacío
function orden(v) {
  const n = Number(v);
  return v !== null && v !== '' && isFinite(n) && n > 0 ? n : 0;
}

// Más reciente primero; sin fecha al final; a igual fecha, por código
function porFecha(a, b) {
  const fa = partesFecha(a.fecha), fb = partesFecha(b.fecha);
  if (fa && fb) {
    const d = (fb.y - fa.y) || (fb.m - fa.m) || (fb.d - fa.d);
    if (d) return d;
  } else if (fa || fb) {
    return fa ? -1 : 1;
  }
  return limpio(a.codigo).localeCompare(limpio(b.codigo));
}

// Acepta 'AAAA-MM-DD' (campo Fecha) o un objeto Date (campo Fecha y hora)
function partesFecha(v) {
  if (!v) return null;
  if (v instanceof Date && !isNaN(v)) return { y: v.getUTCFullYear(), m: v.getUTCMonth() + 1, d: v.getUTCDate() };
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}

// precisionFecha: 'dia' → 27 de febrero de 2012 · 'mes' → Febrero de 2012 · 'anio' → 2012
function fechaTexto(v, precision, lang) {
  const f = partesFecha(v);
  if (!f) return '';
  const d = new Date(Date.UTC(f.y, f.m - 1, f.d, 12));
  const loc = lang === 'en' ? 'en-GB' : 'es-ES';
  let t;
  if (precision === 'anio') t = String(f.y);
  else if (precision === 'mes') t = new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  else t = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function seo(items) {
  return '<ul>' + items.map(it => `<li>${esc(it.title)}${it.medium ? ` — ${esc(it.medium)}` : ''}${it.date ? ` (${esc(it.date)})` : ''}</li>`).join('') + '</ul>';
}

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function limpio(v) {
  return v == null ? '' : String(v).trim();
}
