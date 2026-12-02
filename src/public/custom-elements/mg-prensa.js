/* =====================================================================
   mg-prensa.js — v1.0.1 — 02/12/2026
   v1.0.1: móvil — el deslizamiento vertical sobre las páginas no movía el lector (el
           contenedor de páginas retenía el gesto con overscroll-behavior:contain);
           ahora el gesto pasa al panel y se llega a la 2ª página y siguientes.
   v1.0.0: rejilla de portadas (medio, titular y fecha bajo cada una) + lector a pantalla
           completa con las páginas en vertical, ampliación, contador de página y enlace
           al artículo original. Sin reproductor PDF: solo imágenes servidas por Wix.
   Prensa y Articulista — web pública Marisa Gutiérrez (página "Marisa en los medios")
   ---------------------------------------------------------------------
   Wix:     public/custom-elements/mg-prensa.js
   Tag:     mg-prensa   (Custom Element → Choose Source → Velo file)
   Uso:     un elemento por sección (#prensa, #articulista); el page code manda a cada
            uno solo sus piezas.
   Datos:   page code → $w('#prensa').setAttribute('items',  JSON.stringify([...]))
                        $w('#prensa').setAttribute('config', JSON.stringify({...}))  (opcional)
            Atributo abrir: $w('#prensa').setAttribute('abrir', 'PR005') → abre esa pieza
   Eventos hacia page code — $w('#prensa').on('<nombre>', e => e.detail):
            mgOpen { id, index }   se abre una pieza en el lector
            mgLink { id, link }    clic en "Leer en el medio"
   ---------------------------------------------------------------------
   Contrato de cada item (lo construye el page code a partir del CMS):
     id      string               obligatorio · código de la pieza ("PR005")
     cover   string | {src,w,h}   obligatorio · portada (wix:image://… o https://…)
     pages   (string|{src,w,h})[] páginas del lector, en orden
     medium  string               nombre del medio ("Expansión")
     title   string               titular
     date    string               fecha ya formateada para mostrar ("Abril de 2012")
     text    string               entradilla opcional (línea en blanco = párrafo nuevo)
     link    string               URL del artículo original (botón "Leer en el medio")
     alt     string               texto alternativo (por defecto, title)
   ---------------------------------------------------------------------
   URLs de imagen Wix — formato de @wix/image-kit 1.131.0 (el mismo que mg-mosaico):
     https://static.wixstatic.com/media/{id}/v1/fill/w_{W},h_{H},al_c,q_{Q},enc_auto/{name}.{ext}
     https://static.wixstatic.com/media/{id}/v1/fit/w_{W},h_{H},q_{Q},enc_auto/{name}.{ext}
   Si una variante redimensionada falla, la imagen cae al original.
   ===================================================================== */
(() => {
  'use strict';

  const TAG = 'mg-prensa';
  const VERSION = '1.0.1';
  if (typeof window === 'undefined' || !window.customElements || customElements.get(TAG)) return;

  /* ---------- Valores por defecto (todos sobrescribibles con el atributo config) ---------- */
  const DEFAULTS = {
    breakpoints: { wide: 1001, desktop: 751, tablet: 480 },   // ancho del propio elemento, en px
    cols: { wide: 5, desktop: 4, tablet: 3, mobile: 2 },
    rows: { wide: 2, desktop: 2, tablet: 3, mobile: 4 },      // filas visibles al cargar · 0 = todas
    more: { wide: 2, desktop: 2, tablet: 3, mobile: 4 },      // filas que añade cada "Ver más"
    gap: { wide: 28, desktop: 24, tablet: 18, mobile: 14 },   // px entre columnas (entre filas, 1,6 veces)
    ratio: '3/4',                                             // proporción de la portada (ancho/alto)
    count: true,                                              // número de páginas sobre la portada
    linkMode: 'href',                                         // 'href' (abre pestaña nueva) | 'event'
    quality: 80,
    fontTitle: '',                                            // '' = tipografía heredada del sitio
    fontBody: '',
    colors: {
      placeholder: '#e9e5df',
      ink: '#1c2540',
      muted: '#6b6f7b',
      panel: '#ffffff',
      stage: '#e6e2dc',
      backdrop: 'rgba(18,17,16,.9)',
      border: '#1c2540',
      accent: '#00aeef'
    },
    labels: {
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
    }
  };

  const WIX_STATIC = 'https://static.wixstatic.com/media/';
  const RE_WIX_URI = /^wix:image:\/\/v1\/([^/#]+)(?:\/[^#]*)?(?:#(.*))?$/;
  const RE_WIX_STATIC = /^https:\/\/static\.wixstatic\.com\/media\/([^/?#]+)$/;
  const TILE_WIDTHS = [240, 360, 480, 640, 800];
  const PAGE_WIDTHS = [640, 960, 1280, 1600, 2000, 2400];
  const ZOOMS = [1, 1.5, 2, 3];

  const ICON = {
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4l-8 8 8 8"/></svg>',
    right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4l8 8-8 8"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 12h14"/></svg>',
    pages: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 2h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3zM3 7a1 1 0 0 1 1 1v10a2 2 0 0 0 2 2h10a1 1 0 1 1 0 2H6a4 4 0 0 1-4-4V8a1 1 0 0 1 1-1z"/></svg>',
    ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>'
  };

  /* ---------- Utilidades ---------- */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ESC[c]);
  const str = v => (v == null ? '' : String(v)).trim();
  const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const narrow = () => !!(window.matchMedia && window.matchMedia('(max-width: 899px)').matches);

  function merge(base, over) {
    const out = {};
    Object.keys(base).forEach(k => { out[k] = isObj(base[k]) ? merge(base[k], null) : base[k]; });
    if (!isObj(over)) return out;
    Object.keys(over).forEach(k => {
      const v = over[k];
      out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
    });
    return out;
  }

  function parseJSON(v, fallback) {
    if (v == null || v === '') return fallback;
    try { return JSON.parse(v); } catch (e) { console.warn(`[${TAG}] JSON no válido`, e); return fallback; }
  }

  function ratioOf(r) {
    const m = String(r).match(/^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/);
    if (m && +m[1] > 0 && +m[2] > 0) return { css: `${+m[1]} / ${+m[2]}`, k: +m[2] / +m[1] };
    return { css: '3 / 4', k: 4 / 3 };
  }

  function safeLink(v) {
    const s = str(v);
    return /^(https?:\/\/|\/)/i.test(s) ? s : '';
  }

  function paragraphs(text) {
    return str(text).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
      .map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  }

  /* ---------- Imágenes ---------- */
  // Acepta "wix:image://v1/…#originWidth=…&originHeight=…", una URL o { src, w, h }
  function media(v) {
    let s = v, w = 0, h = 0;
    if (isObj(v)) { s = v.src; w = int(v.w, 0); h = int(v.h, 0); }
    s = str(s);
    if (!s) return null;
    let m = s.match(RE_WIX_URI);
    if (m) {
      const q = new URLSearchParams(m[2] || '');
      return { id: m[1], ow: int(q.get('originWidth'), w), oh: int(q.get('originHeight'), h), url: WIX_STATIC + m[1] };
    }
    m = s.match(RE_WIX_STATIC);
    if (m) return { id: m[1], ow: w, oh: h, url: s };
    if (/^(https?:\/\/|data:image\/|blob:|\/)/i.test(s)) return { id: '', ow: w, oh: h, url: s };
    return null;
  }

  function wixVariant(m, mode, w, h, q) {
    if (!m.id || /\.gif$/i.test(m.id)) return m.url;
    const dot = m.id.lastIndexOf('.');
    const name = dot > 0 ? m.id.slice(0, dot) : m.id;
    const ext = dot > 0 ? m.id.slice(dot + 1) : 'jpg';
    const op = mode === 'fit' ? `fit/w_${w},h_${h}` : `fill/w_${w},h_${h},al_c`;
    return `${m.url}/v1/${op},q_${q},enc_auto/${name}.${ext}`;
  }

  function tileSrc(m, k, q) {
    if (!m.id) return { src: m.url, srcset: '' };
    const maxW = m.ow && m.oh ? Math.max(1, Math.floor(Math.min(m.ow, m.oh / k))) : Infinity;
    const ws = [];
    for (const w of TILE_WIDTHS) {
      const c = Math.min(w, maxW);
      if (!ws.includes(c)) ws.push(c);
      if (c < w) break;
    }
    const set = ws.map(w => `${wixVariant(m, 'fill', w, Math.round(w * k), q)} ${w}w`);
    const d = ws[Math.min(2, ws.length - 1)];
    return { src: wixVariant(m, 'fill', d, Math.round(d * k), q), srcset: set.join(', ') };
  }

  // Página del lector: variantes "fit" por ancho, sin pasar del original
  function pageSrc(m, q) {
    if (!m.id) return { src: m.url, srcset: '' };
    const r = m.ow && m.oh ? m.oh / m.ow : 1.4;
    const out = [];
    for (const w0 of PAGE_WIDTHS) {
      const w = m.ow ? Math.min(w0, m.ow) : w0;
      if (!out.includes(w)) out.push(w);
      if (m.ow && w0 >= m.ow) break;
    }
    const set = out.map(w => `${wixVariant(m, 'fit', w, Math.round(w * r), q)} ${w}w`);
    const d = out[Math.min(1, out.length - 1)];
    return { src: wixVariant(m, 'fit', d, Math.round(d * r), q), srcset: set.join(', ') };
  }

  function normItems(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map((it, i) => {
      if (!isObj(it)) return null;
      const pages = (Array.isArray(it.pages) ? it.pages : []).map(media).filter(Boolean);
      const cover = media(it.cover) || pages[0];
      if (!cover) return null;
      const title = str(it.title);
      return {
        id: str(it.id) || String(i),
        medium: str(it.medium),
        title,
        date: str(it.date),
        text: str(it.text),
        link: safeLink(it.link),
        alt: str(it.alt) || title,
        cover,
        pages: pages.length ? pages : [cover]
      };
    }).filter(Boolean);
  }

  function onImgLoad(e) {
    const t = e.target;
    if (t && t.tagName === 'IMG') t.classList.add('ok');
  }

  function onImgError(e) {
    const t = e.target;
    if (!t || t.tagName !== 'IMG') return;
    const fb = t.getAttribute('data-fb');
    if (fb && !t.hasAttribute('data-fb-done')) {
      t.setAttribute('data-fb-done', '');
      t.removeAttribute('srcset');
      t.src = fb;
    } else {
      t.classList.add('ok', 'err');
    }
  }

  /* ---------- CSS de la rejilla ---------- */
  const GRID_CSS = `
:host{display:block;width:100%}
:host([hidden]){display:none}
*{box-sizing:border-box}
.mg{--cols:4;--gap:24px;--ratio:3 / 4;font-family:var(--fb,inherit);color:var(--ink)}
.grid{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));column-gap:var(--gap);row-gap:calc(var(--gap) * 1.6)}
.cell{min-width:0}
.card{display:flex;flex-direction:column;gap:12px;width:100%;margin:0;padding:0;border:0;background:transparent;font:inherit;color:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}
.th{position:relative;display:block;width:100%;aspect-ratio:var(--ratio);overflow:hidden;background:var(--ph);box-shadow:0 1px 2px rgba(0,0,0,.06),0 6px 18px rgba(0,0,0,.07)}
.th img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .5s ease,transform .7s cubic-bezier(.2,.6,.2,1);-webkit-user-drag:none;user-select:none}
.th img.ok{opacity:1}
.th img.err{opacity:0}
.nb{position:absolute;left:8px;bottom:8px;z-index:2;display:inline-flex;align-items:center;gap:5px;padding:4px 8px 4px 7px;border-radius:999px;background:rgba(14,14,16,.55);color:#fff;font-size:11px;line-height:1;letter-spacing:.04em;font-variant-numeric:tabular-nums;pointer-events:none}
.nb svg{display:block;width:12px;height:12px}
.vl{position:absolute;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;background:rgba(14,14,16,.38);color:#fff;font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:0;transition:opacity .3s ease;pointer-events:none}
.vl span{padding:10px 18px;border:1px solid rgba(255,255,255,.85);border-radius:3px}
.meta{display:flex;flex-direction:column;gap:5px;min-width:0}
.md{font-size:11px;line-height:1.3;letter-spacing:.1em;text-transform:uppercase;color:var(--mut)}
.ti{font-family:var(--ft,inherit);font-size:17px;line-height:1.25;color:var(--ink);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;text-wrap:balance}
.dt{font-size:12px;line-height:1.3;color:var(--mut)}
.card:focus-visible{outline:none}
.card:focus-visible .th{outline:2px solid var(--ink);outline-offset:3px}
@media (hover:hover) and (pointer:fine){
  .card:hover .vl{opacity:1}
  .card:hover .th img.ok{transform:scale(1.035)}
  .card:hover .ti{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
}
.mg[data-bp="mobile"] .card{gap:9px}
.mg[data-bp="mobile"] .ti{font-size:15px}
.mg[data-bp="mobile"] .md{font-size:10px}
.mg[data-bp="mobile"] .nb{left:6px;bottom:6px;font-size:10px}
.more{display:flex;justify-content:center;padding-top:clamp(26px,3.4vw,44px)}
.more[hidden]{display:none}
.more-btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:13px 28px;font:inherit;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--ink);background:transparent;border:1px solid var(--bb);border-radius:4px;cursor:pointer;transition:background .25s ease,color .25s ease}
.more-btn:hover{background:var(--ink);color:var(--inv)}
.more-btn:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
@media (prefers-reduced-motion:reduce){
  .th img,.vl,.more-btn{transition:none}
  .card:hover .th img.ok{transform:none}
}`;

  /* ---------- CSS del lector ---------- */
  const READER_CSS = `
*{box-sizing:border-box;min-width:0}
[hidden]{display:none!important}
.vw{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .28s ease;font-family:var(--fb);color:var(--ink);-webkit-font-smoothing:antialiased}
.vw.on{opacity:1}
.bd{position:absolute;inset:0;background:var(--bdp)}
button{font:inherit;color:inherit;-webkit-tap-highlight-color:transparent}
.panel{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1fr) 360px;grid-template-rows:minmax(0,1fr) auto;width:min(1320px,calc(100vw - 160px));height:min(92vh,1000px);background:var(--panel);overflow:hidden;transform:translateY(10px) scale(.99);transition:transform .32s cubic-bezier(.2,.7,.2,1)}
.vw.on .panel{transform:none}
.stage{grid-column:1;grid-row:1 / span 2;position:relative;background:var(--stage);overflow:hidden}
.sc{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.pg{width:calc(var(--z,1) * 100%);margin:0 auto;padding:24px 24px 88px;display:flex;flex-direction:column;align-items:center;gap:18px}
.p{position:relative;width:100%;max-width:calc(var(--z,1) * var(--maxw,980px));margin:0;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.08),0 10px 30px rgba(0,0,0,.10)}
.p img{display:block;width:100%;height:auto;opacity:0;transition:opacity .4s ease;-webkit-user-drag:none;user-select:none}
.p img.ok{opacity:1}
.p img.err{opacity:0}
.zm{position:absolute;left:50%;bottom:18px;z-index:2;transform:translateX(-50%);display:inline-flex;align-items:center;gap:2px;padding:4px;border-radius:999px;background:rgba(20,20,22,.78);color:#fff;box-shadow:0 4px 18px rgba(0,0,0,.25)}
.zm button{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;padding:0;border:0;border-radius:50%;background:transparent;cursor:pointer}
.zm button:disabled{opacity:.35;cursor:default}
.zm button svg{display:block;width:18px;height:18px}
.zl{min-width:52px;text-align:center;font-size:12px;letter-spacing:.04em;font-variant-numeric:tabular-nums}
.info{grid-column:2;grid-row:1;display:flex;flex-direction:column;padding:48px 36px 16px;overflow-y:auto}
.md{margin:0 0 14px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--mut)}
.t{margin:0 0 14px;font-family:var(--ft);font-weight:400;font-size:30px;line-height:1.12;color:var(--ink);text-wrap:balance}
.dt{margin:0 0 22px;font-size:14px;color:var(--mut)}
.tx{font-size:15px;line-height:1.7;color:var(--ink)}
.tx p{margin:0 0 .9em}
.foot{grid-column:2;grid-row:2;display:flex;flex-direction:column;align-items:flex-start;gap:16px;padding:16px 36px 28px}
.cta{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:44px;padding:13px 22px;border:1px solid var(--bb);border-radius:4px;color:var(--ink);background:transparent;font-size:13px;letter-spacing:.08em;text-transform:uppercase;text-decoration:none;cursor:pointer;transition:background .25s ease,color .25s ease}
.cta svg{display:block;width:16px;height:16px}
.cta:hover{background:var(--ink);color:var(--panel)}
.cnt{margin:0;font-size:12px;letter-spacing:.06em;color:var(--mut);font-variant-numeric:tabular-nums}
.nav{display:flex;width:100%;justify-content:space-between;gap:12px;padding-top:8px;border-top:1px solid rgba(0,0,0,.08)}
.nbt{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:10px 0;border:0;background:transparent;color:var(--mut);font-size:12px;letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.nbt:hover{color:var(--ink)}
.nbt svg{display:block;width:14px;height:14px}
.x{position:absolute;top:16px;right:16px;z-index:3;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.x svg{display:block;width:24px;height:24px}
.pn{position:absolute;top:50%;z-index:2;width:48px;height:48px;margin-top:-24px;padding:0;border:0;background:transparent;color:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;opacity:.75;transition:opacity .2s}
.pn:hover{opacity:1}
.pn svg{display:block;width:30px;height:30px}
.pp{left:20px}.px{right:20px}
.x:focus-visible,.pn:focus-visible,.nbt:focus-visible,.cta:focus-visible,.zm button:focus-visible{outline:2px solid currentColor;outline-offset:3px}
@media (max-width:899px){
  .vw{align-items:stretch}
  .panel{display:flex;flex-direction:column;width:100%;height:100%;overflow-y:auto;overscroll-behavior:contain;transform:translateY(18px)}
  .info{order:0;overflow:visible;padding:22px 64px 16px 18px}
  .stage{order:1;flex:none;overflow:visible}
  .sc{position:static;overflow-x:auto;overflow-y:hidden;overscroll-behavior:auto}
  .pg{padding:12px 10px 18px;gap:12px}
  .foot{order:2;padding:8px 18px calc(28px + env(safe-area-inset-bottom,0px))}
  .t{font-size:24px}
  .dt{margin-bottom:6px}
  .pn{display:none}
  .x{position:fixed;top:max(10px,env(safe-area-inset-top,0px));right:10px;width:40px;height:40px;background:rgba(20,20,22,.6)}
  .x svg{width:20px;height:20px}
  .zm{position:fixed;left:auto;right:12px;bottom:calc(14px + env(safe-area-inset-bottom,0px));transform:none}
}
@media (prefers-reduced-motion:reduce){
  .vw,.panel,.p img,.cta,.pn{transition:none}
  .panel{transform:none}
}`;

  /* ---------- Lector (se monta en document.body para cubrir toda la pantalla) ---------- */
  class Reader {
    constructor(owner) {
      this.o = owner;
      this.h = null;
      this.i = -1;
      this.z = 0;
      this.k = 0;
      this.raf = 0;
      this.lock = null;
      this.back = null;
      this.onKey = this.onKey.bind(this);
      this.onScroll = this.onScroll.bind(this);
      this.onResize = this.onResize.bind(this);
    }

    build() {
      const h = document.createElement('div');
      h.setAttribute('data-mg-prensa-reader', VERSION);
      h.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:none;';
      const r = h.attachShadow({ mode: 'open' });
      r.innerHTML = `<style>${READER_CSS}</style>
<div class="vw" role="dialog" aria-modal="true">
  <div class="bd" data-a="close"></div>
  <button type="button" class="x" data-a="close">${ICON.close}</button>
  <button type="button" class="pn pp" data-a="pi">${ICON.left}</button>
  <button type="button" class="pn px" data-a="ni">${ICON.right}</button>
  <article class="panel">
    <div class="stage">
      <div class="sc"><div class="pg"></div></div>
      <div class="zm">
        <button type="button" data-a="zout">${ICON.minus}</button>
        <span class="zl" aria-live="polite"></span>
        <button type="button" data-a="zin">${ICON.plus}</button>
      </div>
    </div>
    <div class="info">
      <p class="md"></p>
      <h2 class="t"></h2>
      <p class="dt"></p>
      <div class="tx"></div>
    </div>
    <div class="foot">
      <a class="cta" target="_blank" rel="noopener"><span></span>${ICON.ext}</a>
      <p class="cnt" aria-live="polite"></p>
      <div class="nav">
        <button type="button" class="nbt" data-a="pi">${ICON.left}<span></span></button>
        <button type="button" class="nbt" data-a="ni"><span></span>${ICON.right}</button>
      </div>
    </div>
  </article>
</div>`;
      document.body.appendChild(h);
      this.h = h;
      this.r = r;
      const q = s => r.querySelector(s);
      this.vw = q('.vw');
      this.panel = q('.panel');
      this.sc = q('.sc');
      this.pg = q('.pg');
      this.zl = q('.zl');
      this.zin = q('[data-a="zin"]');
      this.zout = q('[data-a="zout"]');
      this.md = q('.md');
      this.t = q('.t');
      this.dt = q('.dt');
      this.tx = q('.tx');
      this.info = q('.info');
      this.cta = q('.cta');
      this.cnt = q('.cnt');
      this.nav = q('.nav');
      this.x = q('.x');

      r.addEventListener('click', e => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const a = b.getAttribute('data-a');
        if (a === 'close') this.close();
        else if (a === 'pi') this.step(-1);
        else if (a === 'ni') this.step(1);
        else if (a === 'zin') this.zoom(this.z + 1);
        else if (a === 'zout') this.zoom(this.z - 1);
      });

      this.cta.addEventListener('click', e => {
        if (this.i < 0) return;
        const it = this.o._items[this.i];
        if (this.o._cfg.linkMode === 'event') e.preventDefault();
        this.o.dispatchEvent(new CustomEvent('mgLink', { detail: { id: it.id, link: it.link } }));
      });

      this.sc.addEventListener('scroll', this.onScroll, { passive: true });
      this.panel.addEventListener('scroll', this.onScroll, { passive: true });
      r.addEventListener('load', onImgLoad, true);
      r.addEventListener('error', onImgError, true);
    }

    style() {
      const c = this.o._cfg, C = c.colors, L = c.labels;
      const inherited = getComputedStyle(this.o).fontFamily || 'inherit';
      const body = str(c.fontBody) || inherited;
      const s = this.h.style;
      s.setProperty('--fb', body);
      s.setProperty('--ft', str(c.fontTitle) || body);
      s.setProperty('--ink', C.ink);
      s.setProperty('--mut', C.muted);
      s.setProperty('--panel', C.panel);
      s.setProperty('--stage', C.stage);
      s.setProperty('--bdp', C.backdrop);
      s.setProperty('--bb', C.border);
      this.x.setAttribute('aria-label', L.close);
      this.zin.setAttribute('aria-label', L.zoomIn);
      this.zout.setAttribute('aria-label', L.zoomOut);
      this.r.querySelector('.pp').setAttribute('aria-label', L.prevItem);
      this.r.querySelector('.px').setAttribute('aria-label', L.nextItem);
      const nb = this.r.querySelectorAll('.nbt span');
      nb[0].textContent = L.prevItem;
      nb[1].textContent = L.nextItem;
      this.cta.querySelector('span').textContent = L.read;
    }

    // Elemento que desplaza las páginas en vertical: el escenario en ordenador, el panel en móvil
    vscroller() { return narrow() ? this.panel : this.sc; }

    open(i, from) {
      const items = this.o._items;
      if (!items.length) return;
      if (!this.h) this.build();
      this.style();
      const wasOpen = this.i >= 0;
      this.i = ((i % items.length) + items.length) % items.length;
      if (!wasOpen) {
        this.back = from || null;
        const de = document.documentElement, b = document.body;
        this.lock = [de.style.overflow, b.style.overflow];
        de.style.overflow = 'hidden';
        b.style.overflow = 'hidden';
        document.addEventListener('keydown', this.onKey, true);
        window.addEventListener('resize', this.onResize);
        this.h.style.display = 'block';
      }
      this.fill();
      if (!wasOpen) {
        requestAnimationFrame(() => requestAnimationFrame(() => { if (this.i >= 0) this.vw.classList.add('on'); }));
        this.x.focus({ preventScroll: true });
      }
      const it = items[this.i];
      this.o.dispatchEvent(new CustomEvent('mgOpen', { detail: { id: it.id, index: this.i } }));
    }

    fill() {
      const it = this.o._items[this.i], c = this.o._cfg, L = c.labels, n = it.pages.length, q = int(c.quality, 80);
      this.vw.setAttribute('aria-label', [it.medium, it.title].filter(Boolean).join(' · ') || L.open);
      this.z = 0;
      this.pg.style.setProperty('--z', '1');
      this.pg.innerHTML = it.pages.map((m, k) => {
        const s = pageSrc(m, q);
        const ar = m.ow && m.oh ? ` style="aspect-ratio:${m.ow} / ${m.oh}"` : '';
        const alt = it.alt + (n > 1 ? ` (${L.page} ${k + 1} ${L.of} ${n})` : '');
        return `<figure class="p"${ar}><img src="${esc(s.src)}"${s.srcset ? ` srcset="${esc(s.srcset)}"` : ''} data-fb="${esc(m.url)}" alt="${esc(alt)}" loading="${k < 2 ? 'eager' : 'lazy'}" decoding="async" draggable="false"></figure>`;
      }).join('');
      this.pg.querySelectorAll('img').forEach(im => { if (im.complete && im.naturalWidth) im.classList.add('ok'); });
      this.sizes();
      this.md.textContent = it.medium;
      this.md.hidden = !it.medium;
      this.t.textContent = it.title;
      this.t.hidden = !it.title;
      this.dt.textContent = it.date;
      this.dt.hidden = !it.date;
      this.tx.innerHTML = paragraphs(it.text);
      this.tx.hidden = !it.text;
      if (it.link) {
        this.cta.setAttribute('href', it.link);
        this.cta.hidden = false;
      } else {
        this.cta.removeAttribute('href');
        this.cta.hidden = true;
      }
      this.nav.hidden = this.o._items.length < 2;
      this.r.querySelectorAll('.pn').forEach(b => { b.hidden = this.o._items.length < 2; });
      this.sc.scrollTop = 0;
      this.sc.scrollLeft = 0;
      this.panel.scrollTop = 0;
      this.info.scrollTop = 0;
      this.k = 0;
      this.zui();
      this.ui();
    }

    // sizes = ancho real al que se pinta cada página (cambia con la ampliación)
    sizes() {
      const w = Math.round(this.pg.getBoundingClientRect().width || this.sc.clientWidth || window.innerWidth);
      const maxw = 980 * ZOOMS[this.z];
      const pw = Math.max(320, Math.min(w - 20, maxw));
      this.pg.querySelectorAll('img[srcset]').forEach(im => { im.sizes = `${pw}px`; });
    }

    zoom(z) {
      z = Math.max(0, Math.min(ZOOMS.length - 1, z));
      if (z === this.z || this.i < 0) return;
      const v = this.vscroller(), sc = this.sc;
      const cx = (sc.scrollLeft + sc.clientWidth / 2) / Math.max(1, sc.scrollWidth);
      const cy = (v.scrollTop + v.clientHeight / 2) / Math.max(1, v.scrollHeight);
      this.z = z;
      this.pg.style.setProperty('--z', String(ZOOMS[z]));
      this.sizes();
      sc.scrollLeft = Math.max(0, cx * sc.scrollWidth - sc.clientWidth / 2);
      v.scrollTop = Math.max(0, cy * v.scrollHeight - v.clientHeight / 2);
      this.zui();
    }

    zui() {
      this.zl.textContent = `${Math.round(ZOOMS[this.z] * 100)}%`;
      this.zout.disabled = this.z <= 0;
      this.zin.disabled = this.z >= ZOOMS.length - 1;
    }

    onScroll() {
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(() => this.ui());
    }

    onResize() {
      if (this.i < 0) return;
      this.sizes();
      this.ui();
    }

    // Página visible = la que cruza el centro de la ventana de lectura
    ui() {
      if (this.i < 0) return;
      const it = this.o._items[this.i], n = it.pages.length, L = this.o._cfg.labels;
      if (n > 1) {
        const v = this.vscroller().getBoundingClientRect();
        const mid = v.top + Math.min(v.height, window.innerHeight) / 2;
        const ps = this.pg.children;
        let k = 0;
        for (let j = 0; j < ps.length; j++) {
          if (ps[j].getBoundingClientRect().top <= mid) k = j; else break;
        }
        this.k = k;
        this.cnt.textContent = `${L.page} ${k + 1} ${L.of} ${n}`;
        const nx = ps[k + 1] && ps[k + 1].querySelector('img');
        if (nx && nx.loading === 'lazy') nx.loading = 'eager';
      }
      this.cnt.hidden = n < 2;
    }

    step(d) {
      if (this.i < 0 || this.o._items.length < 2) return;
      this.open(this.i + d, this.back);
    }

    onKey(e) {
      if (this.i < 0) return;
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'ArrowRight' && this.z === 0) { e.preventDefault(); this.step(1); }
      else if (e.key === 'ArrowLeft' && this.z === 0) { e.preventDefault(); this.step(-1); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); this.zoom(this.z + 1); }
      else if (e.key === '-') { e.preventDefault(); this.zoom(this.z - 1); }
      else if (e.key === 'Tab') this.trap(e);
    }

    trap(e) {
      const f = Array.prototype.filter.call(this.r.querySelectorAll('button, a[href]'),
        el => !el.hidden && !el.disabled && el.getClientRects().length > 0);
      if (!f.length) return;
      e.preventDefault();
      let j = f.indexOf(this.r.activeElement);
      j = e.shiftKey ? (j <= 0 ? f.length - 1 : j - 1) : (j >= f.length - 1 ? 0 : j + 1);
      f[j].focus();
    }

    close() {
      if (this.i < 0) return;
      this.i = -1;
      document.removeEventListener('keydown', this.onKey, true);
      window.removeEventListener('resize', this.onResize);
      this.vw.classList.remove('on');
      if (this.lock) {
        document.documentElement.style.overflow = this.lock[0];
        document.body.style.overflow = this.lock[1];
        this.lock = null;
      }
      setTimeout(() => {
        if (this.i < 0 && this.h) {
          this.h.style.display = 'none';
          this.pg.innerHTML = '';
        }
      }, reduced() ? 0 : 300);
      if (this.back && this.back.isConnected) this.back.focus({ preventScroll: true });
      this.back = null;
    }

    destroy() {
      this.close();
      if (this.h) this.h.remove();
      this.h = null;
    }
  }

  /* ---------- Elemento ---------- */
  class MgPrensa extends HTMLElement {
    static get observedAttributes() { return ['items', 'config', 'abrir']; }

    constructor() {
      super();
      this._cfg = merge(DEFAULTS, null);
      this._items = [];
      this._shown = 0;
      this._cols = 0;
      this._bp = '';
      this._sizes = '';
      this._k = 4 / 3;
      this._reader = null;
      this._abrirPend = '';
      this._onWin = null;
      const r = this.attachShadow({ mode: 'open' });
      r.innerHTML = `<style>${GRID_CSS}</style><div class="mg"><div class="grid" role="list"></div><div class="more" hidden><button type="button" class="more-btn"></button></div></div>`;
      this._wrap = r.querySelector('.mg');
      this._grid = r.querySelector('.grid');
      this._moreWrap = r.querySelector('.more');
      this._moreBtn = r.querySelector('.more-btn');
      this._grid.addEventListener('click', e => {
        const t = e.target.closest('.card');
        if (t) this._open(int(t.getAttribute('data-i'), -1), t);
      });
      this._moreBtn.addEventListener('click', () => this._more());
      r.addEventListener('load', onImgLoad, true);
      r.addEventListener('error', onImgError, true);
      this._ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this._layout()) : null;
      this._applyConfig();
    }

    connectedCallback() {
      if (this._ro) this._ro.observe(this);
      else if (!this._onWin) {
        this._onWin = () => this._layout();
        window.addEventListener('resize', this._onWin);
      }
      this._layout();
    }

    disconnectedCallback() {
      if (this._ro) this._ro.disconnect();
      if (this._onWin) { window.removeEventListener('resize', this._onWin); this._onWin = null; }
      if (this._reader) { this._reader.destroy(); this._reader = null; }
    }

    attributeChangedCallback(name, oldV, newV) {
      if (oldV === newV) return;
      if (name === 'abrir') {
        this._abrirPend = str(newV);
        this._abrir();
        return;
      }
      if (name === 'config') {
        this._cfg = merge(DEFAULTS, parseJSON(newV, {}));
        this._applyConfig();
      } else if (name === 'items') {
        this._items = normItems(parseJSON(newV, []));
      }
      if (this._reader) this._reader.close();
      this._reset();
      if (name === 'items') this._abrir();
    }

    // Abre directamente la pieza con ese código (enlace ?pieza=PR005)
    _abrir() {
      const id = this._abrirPend;
      if (!id || !this._items.length) return;
      const p = this._items.findIndex(it => it.id === id);
      if (p < 0) return;
      this._abrirPend = '';
      if (!this._reader) this._reader = new Reader(this);
      this._reader.open(p, null);
    }

    _applyConfig() {
      const c = this._cfg, C = c.colors, s = this._wrap.style;
      const r = ratioOf(c.ratio);
      this._k = r.k;
      s.setProperty('--ratio', r.css);
      s.setProperty('--ph', C.placeholder);
      s.setProperty('--ink', C.ink);
      s.setProperty('--mut', C.muted);
      s.setProperty('--inv', C.panel);
      s.setProperty('--bb', C.border);
      if (str(c.fontBody)) s.setProperty('--fb', c.fontBody); else s.removeProperty('--fb');
      if (str(c.fontTitle)) s.setProperty('--ft', c.fontTitle); else s.removeProperty('--ft');
      this._moreBtn.textContent = c.labels.more;
    }

    _reset() {
      this._grid.innerHTML = '';
      this._shown = 0;
      this._bp = '';
      this._cols = 0;
      this._layout();
    }

    _layout() {
      const w = this.getBoundingClientRect().width;
      if (!w) return;
      const c = this._cfg, B = c.breakpoints;
      const bp = w >= int(B.wide, 1001) ? 'wide' : w >= int(B.desktop, 751) ? 'desktop' : w >= int(B.tablet, 480) ? 'tablet' : 'mobile';
      const cols = Math.max(1, int(c.cols[bp], 4));
      const gap = Math.max(0, int(c.gap[bp], 24));
      const tw = Math.ceil(((w - gap * (cols - 1)) / cols) / 20) * 20;
      const sizes = `${tw}px`;
      if (sizes !== this._sizes) {
        this._sizes = sizes;
        this._grid.querySelectorAll('img[srcset]').forEach(im => { im.sizes = sizes; });
      }
      if (bp === this._bp && cols === this._cols) return;
      this._bp = bp;
      this._cols = cols;
      this._wrap.style.setProperty('--cols', String(cols));
      this._wrap.style.setProperty('--gap', `${gap}px`);
      this._wrap.setAttribute('data-bp', bp);
      this._fit();
    }

    _fit() {
      const n = this._items.length, cols = this._cols;
      const rows = Math.max(0, int(this._cfg.rows[this._bp], 0));
      let show = rows > 0 ? Math.max(this._shown, cols * rows) : n;
      show = Math.min(n, Math.ceil(show / cols) * cols);
      this._shown = show;
      this._sync();
    }

    _more() {
      const rows = Math.max(1, int(this._cfg.more[this._bp], 2));
      this._shown = Math.min(this._items.length, this._shown + this._cols * rows);
      this._sync();
    }

    _sync() {
      const g = this._grid, have = g.children.length, n = this._shown;
      if (have < n) {
        g.insertAdjacentHTML('beforeend', this._items.slice(have, n).map((it, j) => this._card(it, have + j)).join(''));
        for (let j = have; j < n; j++) {
          const im = g.children[j].querySelector('img');
          if (im && im.complete && im.naturalWidth) im.classList.add('ok');
        }
      } else {
        while (g.children.length > n) g.lastElementChild.remove();
      }
      this._moreWrap.hidden = n >= this._items.length;
    }

    _card(it, i) {
      const c = this._cfg, L = c.labels;
      const s = tileSrc(it.cover, this._k, int(c.quality, 80));
      const n = it.pages.length;
      const label = [it.title, it.medium, it.date].filter(Boolean).join(' · ') || L.open;
      return `<div class="cell" role="listitem"><button type="button" class="card" data-i="${i}" aria-label="${esc(label)}">`
        + `<span class="th"><img src="${esc(s.src)}"${s.srcset ? ` srcset="${esc(s.srcset)}" sizes="${this._sizes}"` : ''} data-fb="${esc(it.cover.url)}" alt="${esc(it.alt)}" loading="lazy" decoding="async" draggable="false">`
        + (c.count !== false && n > 1 ? `<span class="nb" aria-hidden="true">${ICON.pages}${n} ${esc(L.pages)}</span>` : '')
        + `<span class="vl" aria-hidden="true"><span>${esc(L.open)}</span></span></span>`
        + `<span class="meta">`
        + (it.medium ? `<span class="md">${esc(it.medium)}</span>` : '')
        + (it.title ? `<span class="ti">${esc(it.title)}</span>` : '')
        + (it.date ? `<span class="dt">${esc(it.date)}</span>` : '')
        + `</span></button></div>`;
    }

    _open(i, from) {
      if (!this._items[i]) return;
      if (!this._reader) this._reader = new Reader(this);
      this._reader.open(i, from);
    }
  }

  customElements.define(TAG, MgPrensa);
})();
