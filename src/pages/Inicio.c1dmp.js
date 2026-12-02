// =====================================================
// PAGE CODE — Inicio v1.15.0 — 02/12/2026
// v1.15.0: botón flotante "Ir al final" → "Siguiente contenido" (en: "Next section") (mg-mosaico v1.14.0)
// v1.14.0: botón "Copiar texto" en la ventana de compartir (mg-mosaico v1.13.0)
// v1.13.0: hashtags en el texto para redes (labels.shareTags, mg-mosaico v1.12.0)
// v1.12.0: entradilla común en el texto para redes (labels.sharePost, mg-mosaico v1.11.0)
// v1.11.0: en el móvil un solo botón "Facebook, Instagram, LinkedIn…" (mg-mosaico v1.10.0)
// v1.10.2: usa mg-mosaico v1.9.1 (Facebook directo; LinkedIn por el menú del móvil)
// v1.10.1: usa mg-mosaico v1.9.0 (Facebook y LinkedIn por el menú del móvil)
// v1.10.0: en la tarjeta de Facebook/LinkedIn el título es la descripción de la foto
//          (Facebook no enseña og:description en el móvil); aviso para pegar la descripción
// v1.9.0: el visor muestra la descripción de cada foto y la del trabajo
//         (CMS "Trabajos Web v3 — Proyectos", TrabajosWebV3Proyectos)
// v1.8.0: compartir con ventana (WhatsApp, Facebook, LinkedIn, Instagram y más, Copiar enlace);
//         cada foto lleva su número y descripción; enlace ?foto=012 → abre esa foto en el visor
//         y pone su imagen y descripción en las etiquetas para redes (og:image, og:description)
// v1.7.0: datos desde "Trabajos Web v3" (una ficha por foto, agrupadas por trabajo);
//         Top 25 primero en su orden y el resto aleatorio; botón de WhatsApp en cada miniatura;
//         los nombres provisionales (TRABAJO1…, SIN CLASIFICAR) no se muestran en la web
// v1.6.0: carga continua sin tope ni "Ver más" + botón flotante "Ir al final"
// v1.5.0: una miniatura por foto, orden aleatorio, 2 cargas automáticas al bajar antes de "Ver más"
// v1.4.0: sin botón "Explorar proyecto" (no se pasa link al visor)
// v1.3.0: filas al cargar → escritorio 6, móvil 9
// v1.2.0: filas al cargar → escritorio 4, móvil 7
// v1.1.0: breakpoints del mosaico alineados con Studio (1001 / 751)
// Mosaico de trabajos → custom element mg-mosaico v1.14.0
// -----------------------------------------------------
// Archivo:   src/pages/Inicio.c1dmp.js
// Elemento:  Custom Element · ID: mosaico · Tag: mg-mosaico
//            Source: Velo file → public/custom-elements/mg-mosaico.js
// Datos:     CMS "Trabajos Web v3" (TrabajosWebV3)
//            numero, imagen, trabajo, top25, ordenTop, descripcion
//            CMS "Trabajos Web v3 — Proyectos" (TrabajosWebV3Proyectos): trabajo, descripcion
// =====================================================

import wixData from 'wix-data';
import wixLocationFrontend from 'wix-location-frontend';
import wixWindowFrontend from 'wix-window-frontend';
import wixSeoFrontend from 'wix-seo-frontend';

const TAG = '[Inicio v1.15.0]';
const PARAM_FOTO = 'foto';
const EL = '#mosaico';
const COL_TRABAJOS = 'TrabajosWebV3';
const COL_PROYECTOS = 'TrabajosWebV3Proyectos';
const SIN_CLASIFICAR = 'SIN CLASIFICAR';

const LABELS = {
  es: {
    more: 'Ver más proyectos',
    open: 'Explorar proyecto',
    close: 'Cerrar',
    prev: 'Imagen anterior',
    next: 'Imagen siguiente',
    prevItem: 'Proyecto anterior',
    nextItem: 'Proyecto siguiente',
    skip: 'Siguiente contenido',
    share: 'Compartir',
    shareTitle: 'Compartir este trabajo',
    shareText: 'Hola, quizás te interese este trabajo de la interiorista Marisa Gutiérrez:',
    shareMore: 'Más proyectos en',
    shareNative: 'Facebook, Instagram, LinkedIn…',
    shareCopy: 'Copiar enlace',
    shareCopied: 'Enlace copiado',
    shareCopyText: 'Copiar texto',
    shareCopiedText: 'Texto copiado',
    sharePaste: 'Descripción copiada: pégala en el texto de tu publicación.',
    sharePost: 'Un trabajo de la interiorista Marisa Gutiérrez',
    shareTags: '#interiorismo #decoracion #arquitecturadeinteriores #diseñodeinteriores #diseño #interiordesign #MarisaGutierrez',
    alt: 'Proyecto de interiorismo de Marisa Gutiérrez'
  },
  en: {
    more: 'More projects',
    open: 'Explore project',
    close: 'Close',
    prev: 'Previous image',
    next: 'Next image',
    prevItem: 'Previous project',
    nextItem: 'Next project',
    skip: 'Next section',
    share: 'Share',
    shareTitle: 'Share this project',
    shareText: 'Hi, you might like this project by interior designer Marisa Gutiérrez:',
    shareMore: 'More projects at',
    shareNative: 'Facebook, Instagram, LinkedIn…',
    shareCopy: 'Copy link',
    shareCopied: 'Link copied',
    shareCopyText: 'Copy text',
    shareCopiedText: 'Text copied',
    sharePaste: 'Description copied: paste it into your post.',
    sharePost: 'A project by interior designer Marisa Gutiérrez',
    shareTags: '#interiordesign #interiorarchitecture #homedecor #design #interiors #MarisaGutierrez',
    alt: 'Interior design project by Marisa Gutiérrez'
  }
};

$w.onReady(async function () {
  const el = $w(EL);
  const lang = wixWindowFrontend.multilingual.currentLanguage || 'es';
  const labels = LABELS[lang] || LABELS.es;

  el.setAttribute('config', JSON.stringify({
    linkMode: 'event',
    breakpoints: { wide: 1001, desktop: 751, tablet: 751 },
    rows: { wide: 6, mobile: 9 },
    photos: true,
    shuffle: true,
    autoLoad: -1,
    skip: true,
    share: true,
    shareParam: PARAM_FOTO,
    labels
  }));

  el.on('mgLink', (event) => {
    const link = event.detail && event.detail.link;
    if (link) wixLocationFrontend.to(link);
  });

  try {
    const [res, proy] = await Promise.all([
      wixData.query(COL_TRABAJOS).ascending('numero').limit(1000).find(),
      wixData.query(COL_PROYECTOS).limit(1000).find().catch(err => {
        console.error(TAG, 'Error cargando descripciones de trabajos:', err);
        return { items: [] };
      })
    ]);
    const textos = new Map(proy.items.map(p => [limpio(p.trabajo), limpio(p.descripcion)]));
    const items = agrupar(res.items, labels.alt, textos);
    el.setAttribute('items', JSON.stringify(items));
    el.seoMarkup = seo(items);

    // Enlace compartido de una foto: etiquetas para redes + visor abierto en esa foto
    const numero = limpio(wixLocationFrontend.query[PARAM_FOTO]);
    const fila = numero ? res.items.find(r => limpio(r.numero) === numero && limpio(r.imagen)) : null;
    if (fila) {
      await etiquetasFoto(fila, labels);
      el.setAttribute('abrir', numero);
    }
  } catch (err) {
    console.error(TAG, 'Error cargando trabajos:', err);
  }
});

// ═══════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════

function limpio(v) {
  return (v === undefined || v === null) ? '' : String(v).trim();
}

// Los nombres provisionales no se publican: TRABAJO1…, SIN CLASIFICAR
function nombrePublico(trabajo) {
  const t = limpio(trabajo);
  if (!t || t.toUpperCase() === SIN_CLASIFICAR || /^TRABAJO\s*\d+$/i.test(t)) return '';
  return t;
}

// TRABAJO2 antes que TRABAJO10; las fotos sin clasificar, al final
function compararTrabajos(a, b) {
  const ma = a.match(/^(.*?)(\d+)$/);
  const mb = b.match(/^(.*?)(\d+)$/);
  if (ma && mb && ma[1] === mb[1]) return parseInt(ma[2], 10) - parseInt(mb[2], 10);
  return a.localeCompare(b, 'es', { sensitivity: 'base' });
}

// Una ficha por foto → un item por trabajo; cada foto SIN CLASIFICAR es un item propio
function agrupar(rows, alt, textos) {
  const grupos = new Map();
  const sueltas = [];
  rows.forEach(r => {
    const src = limpio(r.imagen);
    if (!src) return;
    const foto = {
      src,
      rank: r.top25 === true && typeof r.ordenTop === 'number' ? r.ordenTop : null,
      num: limpio(r.numero),
      desc: limpio(r.descripcion)
    };
    const trabajo = limpio(r.trabajo) || SIN_CLASIFICAR;
    if (trabajo.toUpperCase() === SIN_CLASIFICAR) {
      sueltas.push({ id: `foto-${limpio(r.numero) || r._id}`, trabajo, fotos: [foto] });
      return;
    }
    if (!grupos.has(trabajo)) grupos.set(trabajo, { id: `trabajo-${trabajo}`, trabajo, fotos: [] });
    grupos.get(trabajo).fotos.push(foto);
  });
  const ordenados = [...grupos.keys()].sort(compararTrabajos).map(k => grupos.get(k)).concat(sueltas);
  return ordenados.map(g => {
    const title = nombrePublico(g.trabajo);
    return {
      id: g.id,
      title,
      subtitle: '',
      text: (textos && textos.get(g.trabajo)) || '',
      cover: g.fotos[0].src,
      images: g.fotos.map(f => f.src),
      ranks: g.fotos.map(f => f.rank),
      nums: g.fotos.map(f => f.num),
      descs: g.fotos.map(f => f.desc),
      alt: title || alt
    };
  });
}

function esc(v) {
  return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Lo que leen Facebook, LinkedIn y WhatsApp al pegar el enlace ?foto=012
async function etiquetasFoto(fila, labels) {
  const nombre = nombrePublico(fila.trabajo);
  const titulo = nombre ? `${nombre} · Marisa Gutiérrez` : labels.alt;
  const desc = limpio(fila.descripcion);
  // Facebook en el móvil solo enseña el título: con descripción, el título es la descripción
  const ogTitulo = desc || titulo;
  const ogDescripcion = desc ? titulo : labels.alt;
  try {
    await wixSeoFrontend.setMetaTags([
      { name: 'description', content: desc || labels.alt },
      { property: 'og:title', content: ogTitulo },
      { property: 'og:description', content: ogDescripcion },
      { property: 'og:image', content: limpio(fila.imagen) },
      { property: 'og:url', content: wixLocationFrontend.url },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' }
    ]);
  } catch (err) {
    console.error(TAG, 'Error en etiquetas de la foto:', err);
  }
}

function seo(items) {
  const conNombre = items.filter(it => it.title);
  if (!conNombre.length) return '';
  return '<ul>' + conNombre.map(it => {
    const name = it.link ? `<a href="${esc(it.link)}">${esc(it.title)}</a>` : esc(it.title);
    return `<li>${name}${it.subtitle ? ' — ' + esc(it.subtitle) : ''}</li>`;
  }).join('') + '</ul>';
}
