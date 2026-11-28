/* =====================================================================
   mg-gestor.js — v1.1.0 — 28/11/2026
   Gestor del mosaico de trabajos — web pública Marisa Gutiérrez
   Vista de todas las fotos agrupadas por trabajo, mover fotos entre
   trabajos, renombrar trabajos y elegir y ordenar el Top 25.
   v1.1.0: descripción de cada foto (lápiz en la miniatura) y de cada
           trabajo (botón Descripción en la cabecera del trabajo)
   ---------------------------------------------------------------------
   Wix:     public/custom-elements/mg-gestor.js
   Tag:     mg-gestor   (Custom Element → Choose Source → Velo file)
   Datos:   page code → $w('#gestor').setAttribute('fotos',  JSON.stringify([...]))
                        $w('#gestor').setAttribute('proyectos', JSON.stringify([{ trabajo, descripcion }]))
                        $w('#gestor').setAttribute('estado', JSON.stringify({ tipo, texto }))
            tipo: 'ok' | 'error' | 'info'
   Eventos hacia page code — $w('#gestor').on('<nombre>', e => e.detail):
            mgGuardar   { cambios: [{ _id, trabajo, top25, ordenTop, descripcion }],
                          proyectos: [{ trabajo, descripcion }] (lista completa) o null si no cambian }
            mgRecargar  {}
   ---------------------------------------------------------------------
   Contrato de cada foto (lo devuelve backend/mosaicoGestor.web.js):
     _id       string    obligatorio
     numero    string    "001"…
     imagen    string    wix:image://… o https://…
     trabajo   string    "TRABAJO1"… o "SIN CLASIFICAR"
     top25     boolean
     ordenTop  number    1…25 (solo si top25)
     descripcion string  texto libre (puede ir vacío)
   ---------------------------------------------------------------------
   URLs de imagen Wix — mismo formato que mg-mosaico (@wix/image-kit 1.131.0):
     https://static.wixstatic.com/media/{id}/v1/fill/w_{W},h_{H},al_c,q_{Q},enc_auto/{name}.{ext}
   ===================================================================== */
(() => {
  'use strict';

  const TAG = 'mg-gestor';
  const VERSION = '1.1.0';
  if (typeof window === 'undefined' || !window.customElements || customElements.get(TAG)) return;

  const MAX_TOP = 25;
  const SIN_CLASIFICAR = 'SIN CLASIFICAR';
  const NUEVO = '__nuevo__';
  const THUMB = 300;
  const QUALITY = 75;

  const WIX_STATIC = 'https://static.wixstatic.com/media/';
  const RE_WIX_URI = /^wix:image:\/\/v1\/([^/#]+)(?:\/[^#]*)?(?:#(.*))?$/;
  const RE_WIX_STATIC = /^https:\/\/static\.wixstatic\.com\/media\/([^/?#]+)$/;

  /* ---------- Utilidades ---------- */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ESC[c]);
  const str = v => (v == null ? '' : String(v)).trim();

  function parseJSON(v, fallback) {
    if (v == null || v === '') return fallback;
    try { return JSON.parse(v); } catch (e) { console.warn(`[${TAG}] JSON no válido`, e); return fallback; }
  }

  function thumbUrl(src, ancho, modo) {
    const w = ancho || THUMB;
    const s = str(src);
    if (!s) return '';
    let id = '';
    let m = s.match(RE_WIX_URI);
    if (m) id = m[1];
    else {
      m = s.match(RE_WIX_STATIC);
      if (m) id = m[1];
    }
    if (!id) return /^(https?:\/\/|data:image\/|blob:|\/)/i.test(s) ? s : '';
    if (/\.gif$/i.test(id)) return WIX_STATIC + id;
    const dot = id.lastIndexOf('.');
    const name = dot > 0 ? id.slice(0, dot) : id;
    const ext = dot > 0 ? id.slice(dot + 1) : 'jpg';
    if (modo === 'fit') return `${WIX_STATIC}${id}/v1/fit/w_${w},h_${w},q_${QUALITY},enc_auto/${name}.${ext}`;
    return `${WIX_STATIC}${id}/v1/fill/w_${w},h_${w},al_c,q_${QUALITY},enc_auto/${name}.${ext}`;
  }

  // TRABAJO2 antes que TRABAJO10; SIN CLASIFICAR siempre al final
  function compararTrabajos(a, b) {
    if (a === b) return 0;
    if (a === SIN_CLASIFICAR) return 1;
    if (b === SIN_CLASIFICAR) return -1;
    const ma = a.match(/^(.*?)(\d+)$/);
    const mb = b.match(/^(.*?)(\d+)$/);
    if (ma && mb && ma[1] === mb[1]) return parseInt(ma[2], 10) - parseInt(mb[2], 10);
    return a.localeCompare(b, 'es', { sensitivity: 'base' });
  }

  function normFotos(arr) {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(f => f && typeof f === 'object' && str(f._id))
      .map(f => ({
        _id: str(f._id),
        numero: str(f.numero),
        imagen: str(f.imagen),
        trabajo: str(f.trabajo) || SIN_CLASIFICAR,
        top25: f.top25 === true,
        ordenTop: typeof f.ordenTop === 'number' ? f.ordenTop : null,
        descripcion: str(f.descripcion)
      }))
      .sort((a, b) => a.numero.localeCompare(b.numero, 'es', { numeric: true }));
  }

  function normProyectos(arr) {
    const m = new Map();
    if (!Array.isArray(arr)) return m;
    arr.forEach(p => {
      const t = str(p && p.trabajo), d = str(p && p.descripcion);
      if (t && t !== SIN_CLASIFICAR && d) m.set(t, d);
    });
    return m;
  }

  /* ---------- Estilos ---------- */
  const CSS = `
:host{display:block;width:100%;container-type:inline-size;--ink:#1c2540;--muted:#6b6f7b;--line:#e3dfd8;--bg:#f6f4f1;--card:#fff;--acc:#00aeef;--top:#c8a24a;--err:#b3261e}
:host([hidden]){display:none}
*{box-sizing:border-box;min-width:0}
.g{font-family:inherit;color:var(--ink);background:var(--bg);padding:20px 20px 96px}
button,select,input{font:inherit;color:inherit}
button{cursor:pointer}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;padding:16px 18px;background:var(--card);border:1px solid var(--line);border-radius:10px}
.tit{display:flex;flex-direction:column;gap:2px;margin-right:auto}
.tit b{font-size:20px;font-weight:600;line-height:1.2}
.tit span{font-size:13px;color:var(--muted)}
.ctrl{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.ctrl label{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted)}
select,input[type=text]{min-height:40px;padding:8px 10px;font-size:15px;background:#fff;border:1px solid var(--line);border-radius:6px}
input[type=text]{width:130px}
.btn{min-height:40px;padding:9px 16px;font-size:14px;border:1px solid var(--ink);border-radius:6px;background:transparent}
.btn.pri{background:var(--ink);color:#fff}
.btn:disabled{opacity:.4;cursor:default}
.btn:focus-visible,select:focus-visible,input:focus-visible,textarea:focus-visible,.t-img:focus-visible,.star:focus-visible,.ed:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.msg{flex-basis:100%;min-height:0;font-size:14px}
.msg:empty{display:none}
.msg[data-tipo=ok]{color:#1d6b3a}
.msg[data-tipo=error]{color:var(--err)}
.cuerpo{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:20px;margin-top:20px;align-items:start}
.vacio{padding:40px;text-align:center;color:var(--muted);background:var(--card);border:1px dashed var(--line);border-radius:10px}
.sec{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px 16px;margin-bottom:14px}
.sec-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 12px}
.sec-h h3{margin:0;font-size:16px;font-weight:600}
.sec-h .n{font-size:13px;color:var(--muted)}
.sec-h .mini{min-height:32px;padding:5px 12px;font-size:13px}
.sec-h .selt{margin-left:auto}
.sec-h form{display:flex;gap:8px;align-items:center}
.sec-h form input{width:200px}
.sec-d{margin:-4px 0 12px;font-size:14px;line-height:1.45;color:var(--muted);white-space:pre-line}
.rej{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:8px}
.t{position:relative;border-radius:8px;overflow:hidden;background:#ebe7e0;border:2px solid transparent}
.t.sel{border-color:var(--acc)}
.t.top{box-shadow:inset 0 0 0 2px var(--top)}
.t.oculta{display:none}
.t-img{display:block;width:100%;aspect-ratio:1;padding:0;border:0;background:none}
.t-img img{display:block;width:100%;height:100%;object-fit:cover;-webkit-user-drag:none;user-select:none}
.num{position:absolute;left:6px;bottom:6px;padding:2px 7px;font-size:12px;font-weight:600;color:#fff;background:rgba(20,22,30,.72);border-radius:4px;pointer-events:none}
.pos{position:absolute;left:6px;top:6px;min-width:24px;padding:2px 6px;font-size:12px;font-weight:700;text-align:center;color:#1c1c1c;background:var(--top);border-radius:4px;pointer-events:none}
.star{position:absolute;right:6px;top:6px;display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border:0;border-radius:50%;background:rgba(20,22,30,.55);color:#fff}
.star svg{width:18px;height:18px;display:block}
.star[aria-pressed=true]{background:var(--top);color:#1c1c1c}
.star:disabled{opacity:.35;cursor:default}
.chk{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:none;width:32px;height:32px;border-radius:50%;background:var(--acc);color:#fff;align-items:center;justify-content:center;pointer-events:none}
.chk svg{width:18px;height:18px}
.ed{position:absolute;right:6px;bottom:6px;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border:0;border-radius:50%;background:rgba(20,22,30,.55);color:#fff}
.ed svg{width:15px;height:15px;display:block}
.ed.con{background:var(--acc)}
.t.sel .chk{display:inline-flex}
.top-p{position:sticky;top:16px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 14px 16px}
.top-p h3{display:flex;align-items:baseline;gap:8px;margin:0 0 4px;font-size:16px;font-weight:600}
.top-p h3 span{font-size:13px;font-weight:500;color:var(--muted)}
.top-p p{margin:0 0 10px;font-size:13px;color:var(--muted)}
.tl{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.tl li{display:grid;grid-template-columns:22px 48px minmax(0,1fr) auto;align-items:center;gap:8px;padding:5px 6px;border:1px solid var(--line);border-radius:8px;background:#fff;cursor:grab}
.tl li.drag{opacity:.4}
.tl li.over{border-color:var(--acc)}
.tl .p{font-size:13px;font-weight:700;text-align:center}
.tl img{width:48px;height:48px;object-fit:cover;border-radius:5px;display:block}
.tl .d{display:flex;flex-direction:column;font-size:12px;line-height:1.3}
.tl .d b{font-size:13px}
.tl .d span{color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tl .a{display:flex;gap:2px}
.tl .a button{width:28px;height:28px;padding:0;border:1px solid var(--line);border-radius:5px;background:#fff;font-size:14px;line-height:1}
.tl .a button:disabled{opacity:.3;cursor:default}
.tl-vacio{padding:18px 8px;text-align:center;font-size:13px;color:var(--muted);border:1px dashed var(--line);border-radius:8px}
.acc{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:50;display:flex;flex-wrap:wrap;align-items:center;gap:10px;max-width:calc(100vw - 24px);padding:10px 14px;background:var(--ink);color:#fff;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.25)}
.acc[hidden]{display:none}
.acc select,.acc input{color:var(--ink)}
.acc .btn{border-color:#fff;color:#fff}
.acc .btn.pri{background:#fff;color:var(--ink)}
.acc input[hidden]{display:none}
.dlg{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(14,16,24,.55)}
.dlg[hidden]{display:none}
.dlg-c{display:flex;flex-direction:column;gap:12px;width:min(560px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:18px;background:var(--card);border-radius:12px}
.dlg-c h3{margin:0;font-size:17px;font-weight:600}
.dlg-s{margin:0;font-size:13px;color:var(--muted)}
.dlg-s:empty{display:none}
.dlg-img{display:block;max-width:100%;max-height:45vh;margin:0 auto;border-radius:8px;object-fit:contain}
.dlg-img[hidden],.dlg-tira[hidden]{display:none}
.dlg-tira{display:flex;gap:6px;overflow-x:auto}
.dlg-tira img{flex:none;width:64px;height:64px;object-fit:cover;border-radius:6px}
textarea{width:100%;min-height:130px;padding:10px;font:inherit;font-size:15px;line-height:1.45;color:inherit;background:#fff;border:1px solid var(--line);border-radius:6px;resize:vertical}
.dlg-b{display:flex;justify-content:flex-end;gap:10px}
@container (max-width: 900px){
  .cuerpo{grid-template-columns:minmax(0,1fr)}
  .top-p{position:static;order:-1}
}
@container (max-width: 600px){
  .g{padding:12px 10px 110px}
  .rej{grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px}
  input[type=text]{width:100px}
  .sec-h form input{width:150px}
}
`;

  const ICON_STAR = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 16.8l-5.4 2.9 1-6.1L3.2 9.3l6.1-.9z"/></svg>';
  const ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
  const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  /* ---------- Elemento ---------- */
  class MgGestor extends HTMLElement {
    static get observedAttributes() { return ['fotos', 'proyectos', 'estado']; }

    constructor() {
      super();
      this._orig = new Map();      // _id → foto tal como llegó
      this._fotos = new Map();     // _id → estado actual
      this._top = [];              // _ids en orden
      this._descOrig = new Map();  // trabajo → descripción tal como llegó
      this._desc = new Map();      // trabajo → descripción actual
      this._editando = null;       // { tipo: 'foto' | 'trabajo', clave }
      this._sel = new Set();       // _ids seleccionadas para mover
      this._filtro = '';           // '' = todos · '__top__' · nombre de trabajo
      this._busca = '';
      this._renombrando = '';
      this._dragId = '';
      this._guardando = false;
      this._onUnload = e => {
        if (this._cambios().length || this._cambiosProyectos().n) { e.preventDefault(); e.returnValue = ''; }
      };

      const r = this.attachShadow({ mode: 'open' });
      r.innerHTML = `<style>${CSS}</style>
<div class="g">
  <header class="bar">
    <div class="tit"><b>Gestor del mosaico</b><span class="resumen"></span></div>
    <div class="ctrl">
      <label>Ver <select class="fil"></select></label>
      <input type="text" class="bus" placeholder="Buscar nº" inputmode="numeric" aria-label="Buscar por número">
      <button type="button" class="btn rec">Recargar</button>
      <button type="button" class="btn pri gua" disabled>Guardar cambios</button>
    </div>
    <div class="msg" role="status" aria-live="polite"></div>
  </header>
  <div class="cuerpo">
    <main class="lista"></main>
    <aside class="top-p">
      <h3>Top ${MAX_TOP} <span class="cnt"></span></h3>
      <p>Salen primero en el mosaico, en este orden. Arrastra o usa las flechas para ordenar.</p>
      <ol class="tl"></ol>
    </aside>
  </div>
  <div class="dlg" hidden>
    <div class="dlg-c" role="dialog" aria-modal="true" aria-labelledby="dlg-t">
      <h3 id="dlg-t"></h3>
      <p class="dlg-s"></p>
      <img class="dlg-img" alt="" hidden>
      <div class="dlg-tira" hidden></div>
      <textarea maxlength="3000" aria-label="Descripción"></textarea>
      <div class="dlg-b">
        <button type="button" class="btn can-d">Cancelar</button>
        <button type="button" class="btn pri ok-d">Aceptar</button>
      </div>
    </div>
  </div>
  <div class="acc" hidden>
    <span class="acc-n"></span>
    <label>Mover a <select class="dest"></select></label>
    <input type="text" class="nuevo" placeholder="Nombre del trabajo" hidden aria-label="Nombre del trabajo nuevo">
    <button type="button" class="btn pri mov">Mover</button>
    <button type="button" class="btn lim">Quitar selección</button>
  </div>
</div>`;

      this._$ = s => r.querySelector(s);
      this._lista = this._$('.lista');
      this._tl = this._$('.tl');
      this._msg = this._$('.msg');

      this._$('.fil').addEventListener('change', e => { this._filtro = e.target.value; this._aplicarFiltro(); });
      this._$('.bus').addEventListener('input', e => { this._busca = str(e.target.value); this._aplicarFiltro(); });
      this._$('.gua').addEventListener('click', () => this._guardar());
      this._$('.rec').addEventListener('click', () => {
        const pendientes = this._cambios().length + this._cambiosProyectos().n;
        if (pendientes && !window.confirm('Hay cambios sin guardar. ¿Recargar y perderlos?')) return;
        if (pendientes) this._descartar();
        this.dispatchEvent(new CustomEvent('mgRecargar', { detail: {} }));
      });
      this._$('.dest').addEventListener('change', e => {
        const nuevo = this._$('.nuevo');
        nuevo.hidden = e.target.value !== NUEVO;
        if (!nuevo.hidden) { nuevo.value = this._siguienteTrabajo(); nuevo.focus(); nuevo.select(); }
      });
      this._$('.mov').addEventListener('click', () => this._mover());
      this._$('.lim').addEventListener('click', () => { this._sel.clear(); this._render(); });
      this._$('.can-d').addEventListener('click', () => this._cerrarEditor());
      this._$('.ok-d').addEventListener('click', () => this._aceptarEditor());
      this._$('.dlg').addEventListener('click', e => { if (e.target === e.currentTarget) this._cerrarEditor(); });
      this._$('.dlg').addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); this._cerrarEditor(); }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this._aceptarEditor(); }
      });

      this._lista.addEventListener('click', e => this._clickLista(e));
      this._lista.addEventListener('submit', e => this._submitRenombrar(e));

      this._tl.addEventListener('click', e => this._clickTop(e));
      this._tl.addEventListener('dragstart', e => {
        const li = e.target.closest('li[data-id]');
        if (!li) return;
        this._dragId = li.getAttribute('data-id');
        li.classList.add('drag');
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', this._dragId); }
      });
      this._tl.addEventListener('dragover', e => {
        const li = e.target.closest('li[data-id]');
        if (!li || !this._dragId) return;
        e.preventDefault();
        this._tl.querySelectorAll('li.over').forEach(x => x.classList.remove('over'));
        li.classList.add('over');
      });
      this._tl.addEventListener('drop', e => {
        const li = e.target.closest('li[data-id]');
        if (!li || !this._dragId) return;
        e.preventDefault();
        this._moverEnTop(this._dragId, this._top.indexOf(li.getAttribute('data-id')));
      });
      this._tl.addEventListener('dragend', () => {
        this._dragId = '';
        this._tl.querySelectorAll('li.drag, li.over').forEach(x => x.classList.remove('drag', 'over'));
      });
    }

    connectedCallback() { window.addEventListener('beforeunload', this._onUnload); }
    disconnectedCallback() { window.removeEventListener('beforeunload', this._onUnload); }

    attributeChangedCallback(name, oldV, newV) {
      if (oldV === newV) return;
      if (name === 'fotos') this._cargar(parseJSON(newV, []));
      else if (name === 'proyectos') this._cargarProyectos(parseJSON(newV, []));
      else if (name === 'estado') this._estado(parseJSON(newV, {}));
    }

    /* ---------- Datos ---------- */
    _cargar(arr) {
      const fotos = normFotos(arr);
      this._orig = new Map(fotos.map(f => [f._id, { ...f }]));
      this._fotos = new Map(fotos.map(f => [f._id, { ...f }]));
      this._top = fotos.filter(f => f.top25)
        .sort((a, b) => (a.ordenTop == null ? Infinity : a.ordenTop) - (b.ordenTop == null ? Infinity : b.ordenTop))
        .slice(0, MAX_TOP)
        .map(f => f._id);
      this._renumerarTop();
      this._sel.clear();
      this._renombrando = '';
      this._guardando = false;
      this._render();
    }

    // Vuelve al estado recibido (si se recarga sin cambios en los datos, el atributo no cambia)
    _descartar() {
      this._cargar([...this._orig.values()]);
      this._desc = new Map(this._descOrig);
      this._render();
    }

    _cargarProyectos(arr) {
      this._descOrig = normProyectos(arr);
      this._desc = new Map(this._descOrig);
      this._render();
    }

    _estado(e) {
      const tipo = ['ok', 'error', 'info'].includes(e && e.tipo) ? e.tipo : 'info';
      this._msg.setAttribute('data-tipo', tipo);
      this._msg.textContent = str(e && e.texto);
      if (tipo === 'error' || tipo === 'ok') { this._guardando = false; this._actualizarBarra(); }
    }

    _trabajos() {
      const cuenta = new Map();
      this._fotos.forEach(f => cuenta.set(f.trabajo, (cuenta.get(f.trabajo) || 0) + 1));
      return [...cuenta.keys()].sort(compararTrabajos).map(t => ({ nombre: t, n: cuenta.get(t) }));
    }

    _siguienteTrabajo() {
      let max = 0;
      this._fotos.forEach(f => {
        const m = f.trabajo.match(/^TRABAJO(\d+)$/);
        if (m) max = Math.max(max, parseInt(m[1], 10));
      });
      return `TRABAJO${max + 1}`;
    }

    _renumerarTop() {
      const enTop = new Set(this._top);
      this._fotos.forEach(f => {
        f.top25 = enTop.has(f._id);
        f.ordenTop = f.top25 ? this._top.indexOf(f._id) + 1 : null;
      });
    }

    _cambios() {
      const out = [];
      this._fotos.forEach(f => {
        const o = this._orig.get(f._id);
        if (!o || o.trabajo !== f.trabajo || o.top25 !== f.top25 || o.ordenTop !== f.ordenTop || o.descripcion !== f.descripcion) {
          out.push({ _id: f._id, trabajo: f.trabajo, top25: f.top25, ordenTop: f.ordenTop, descripcion: f.descripcion });
        }
      });
      return out;
    }

    // Descripciones de trabajo: solo cuentan los trabajos que existen (sin SIN CLASIFICAR)
    _mapaProyectos(desc, fotos) {
      const existen = new Set();
      fotos.forEach(f => { if (f.trabajo !== SIN_CLASIFICAR) existen.add(f.trabajo); });
      const m = new Map();
      desc.forEach((d, t) => { if (existen.has(t) && d) m.set(t, d); });
      return m;
    }

    _cambiosProyectos() {
      const antes = this._mapaProyectos(this._descOrig, this._orig);
      const ahora = this._mapaProyectos(this._desc, this._fotos);
      let n = 0;
      new Set([...antes.keys(), ...ahora.keys()]).forEach(t => { if (antes.get(t) !== ahora.get(t)) n++; });
      return { n, lista: [...ahora].map(([trabajo, descripcion]) => ({ trabajo, descripcion })) };
    }

    /* ---------- Acciones ---------- */
    _toggleTop(id) {
      const i = this._top.indexOf(id);
      if (i >= 0) this._top.splice(i, 1);
      else if (this._top.length < MAX_TOP) this._top.push(id);
      else { this._estado({ tipo: 'error', texto: `El Top ${MAX_TOP} está completo. Quita una foto antes de añadir otra.` }); return; }
      this._renumerarTop();
      this._render();
    }

    _moverEnTop(id, destino) {
      const i = this._top.indexOf(id);
      if (i < 0 || destino < 0 || destino >= this._top.length || i === destino) return;
      this._top.splice(i, 1);
      this._top.splice(destino, 0, id);
      this._renumerarTop();
      this._render();
    }

    _mover() {
      if (!this._sel.size) return;
      const dest = this._$('.dest').value;
      const nombre = dest === NUEVO ? str(this._$('.nuevo').value) : dest;
      if (!nombre) { this._estado({ tipo: 'error', texto: 'Escribe el nombre del trabajo de destino.' }); return; }
      const n = this._sel.size;
      this._sel.forEach(id => { const f = this._fotos.get(id); if (f) f.trabajo = nombre; });
      this._sel.clear();
      this._estado({ tipo: 'info', texto: `${n} foto${n === 1 ? '' : 's'} movida${n === 1 ? '' : 's'} a ${nombre}. Falta guardar.` });
      this._render();
    }

    _clickLista(e) {
      const star = e.target.closest('.star');
      if (star) { this._toggleTop(star.closest('.t').getAttribute('data-id')); return; }
      const ed = e.target.closest('.ed');
      if (ed) { this._abrirEditor('foto', ed.closest('.t').getAttribute('data-id')); return; }
      const desc = e.target.closest('.desc');
      if (desc) { this._abrirEditor('trabajo', desc.getAttribute('data-t')); return; }
      const img = e.target.closest('.t-img');
      if (img) {
        const id = img.closest('.t').getAttribute('data-id');
        if (this._sel.has(id)) this._sel.delete(id); else this._sel.add(id);
        this._render();
        return;
      }
      const ren = e.target.closest('.ren');
      if (ren) { this._renombrando = ren.getAttribute('data-t'); this._render(); return; }
      const can = e.target.closest('.can');
      if (can) { this._renombrando = ''; this._render(); return; }
      const selT = e.target.closest('.selt');
      if (selT) {
        const t = selT.getAttribute('data-t');
        const ids = [...this._fotos.values()].filter(f => f.trabajo === t).map(f => f._id);
        const todas = ids.every(id => this._sel.has(id));
        ids.forEach(id => { if (todas) this._sel.delete(id); else this._sel.add(id); });
        this._render();
      }
    }

    _submitRenombrar(e) {
      e.preventDefault();
      const form = e.target;
      const viejo = form.getAttribute('data-t');
      const nuevo = str(form.querySelector('input').value);
      if (!nuevo || nuevo === viejo) { this._renombrando = ''; this._render(); return; }
      const existe = [...this._fotos.values()].some(f => f.trabajo === nuevo);
      this._fotos.forEach(f => { if (f.trabajo === viejo) f.trabajo = nuevo; });
      if (this._desc.has(viejo)) {
        if (!this._desc.get(nuevo)) this._desc.set(nuevo, this._desc.get(viejo));
        this._desc.delete(viejo);
      }
      if (this._filtro === viejo) this._filtro = nuevo;
      this._renombrando = '';
      this._estado({ tipo: 'info', texto: existe ? `${viejo} unido a ${nuevo}. Falta guardar.` : `${viejo} ahora se llama ${nuevo}. Falta guardar.` });
      this._render();
    }

    _clickTop(e) {
      const b = e.target.closest('button[data-acc]');
      if (!b) return;
      const id = b.closest('li').getAttribute('data-id');
      const i = this._top.indexOf(id);
      const acc = b.getAttribute('data-acc');
      if (acc === 'sube') this._moverEnTop(id, i - 1);
      else if (acc === 'baja') this._moverEnTop(id, i + 1);
      else if (acc === 'quita') this._toggleTop(id);
    }

    _guardar() {
      const cambios = this._cambios();
      const proy = this._cambiosProyectos();
      const total = cambios.length + proy.n;
      if (!total || this._guardando) return;
      this._guardando = true;
      this._estado({ tipo: 'info', texto: `Guardando ${total} cambio${total === 1 ? '' : 's'}…` });
      this._actualizarBarra();
      this.dispatchEvent(new CustomEvent('mgGuardar', { detail: { cambios, proyectos: proy.n ? proy.lista : null } }));
    }

    /* ---------- Editor de descripciones ---------- */
    _abrirEditor(tipo, clave) {
      const dlg = this._$('.dlg');
      const img = this._$('.dlg-img');
      const tira = this._$('.dlg-tira');
      const area = this._$('.dlg textarea');
      if (tipo === 'foto') {
        const f = this._fotos.get(clave);
        if (!f) return;
        this._$('#dlg-t').textContent = `Descripción de la foto ${f.numero}`;
        this._$('.dlg-s').textContent = f.trabajo;
        img.src = thumbUrl(f.imagen, 800, 'fit');
        img.hidden = false;
        tira.hidden = true;
        tira.innerHTML = '';
        area.value = f.descripcion;
        area.placeholder = 'Qué se ve en la foto: espacio, materiales, detalle…';
      } else {
        const fotos = [...this._fotos.values()].filter(f => f.trabajo === clave);
        this._$('#dlg-t').textContent = `Descripción de ${clave}`;
        this._$('.dlg-s').textContent = `${fotos.length} foto${fotos.length === 1 ? '' : 's'}`;
        img.hidden = true;
        img.removeAttribute('src');
        tira.innerHTML = fotos.slice(0, 12).map(f => `<img src="${esc(thumbUrl(f.imagen, 128))}" alt="" loading="lazy">`).join('');
        tira.hidden = false;
        area.value = this._desc.get(clave) || '';
        area.placeholder = 'Descripción del proyecto: tipo de espacio, encargo, ubicación, enfoque…';
      }
      this._editando = { tipo, clave };
      dlg.hidden = false;
      area.focus();
    }

    _cerrarEditor() {
      this._editando = null;
      this._$('.dlg').hidden = true;
    }

    _aceptarEditor() {
      const ed = this._editando;
      if (!ed) return;
      const valor = str(this._$('.dlg textarea').value);
      if (ed.tipo === 'foto') {
        const f = this._fotos.get(ed.clave);
        if (f) f.descripcion = valor;
      } else if (valor) this._desc.set(ed.clave, valor);
      else this._desc.delete(ed.clave);
      this._cerrarEditor();
      this._estado({ tipo: 'info', texto: 'Descripción actualizada. Falta guardar.' });
      this._render();
    }

    /* ---------- Pintado ---------- */
    _render() {
      const trabajos = this._trabajos();
      this._pintarFiltros(trabajos);
      this._pintarLista(trabajos);
      this._pintarTop();
      this._pintarAccion(trabajos);
      this._aplicarFiltro();
      this._actualizarBarra();
    }

    _pintarFiltros(trabajos) {
      const fil = this._$('.fil');
      if (this._filtro && this._filtro !== '__top__' && !trabajos.some(t => t.nombre === this._filtro)) this._filtro = '';
      fil.innerHTML = `<option value="">Todos los trabajos (${this._fotos.size})</option>`
        + `<option value="__top__">Top ${MAX_TOP} (${this._top.length})</option>`
        + trabajos.map(t => `<option value="${esc(t.nombre)}">${esc(t.nombre)} (${t.n})</option>`).join('');
      fil.value = this._filtro;
    }

    _tarjeta(f) {
      const pos = f.top25 ? `<span class="pos">${f.ordenTop}</span>` : '';
      const lleno = !f.top25 && this._top.length >= MAX_TOP;
      return `<div class="t${this._sel.has(f._id) ? ' sel' : ''}${f.top25 ? ' top' : ''}" data-id="${esc(f._id)}" data-num="${esc(f.numero)}">`
        + `<button type="button" class="t-img" aria-pressed="${this._sel.has(f._id)}" aria-label="Seleccionar foto ${esc(f.numero)}">`
        + `<img src="${esc(thumbUrl(f.imagen))}" alt="" loading="lazy" decoding="async" draggable="false"></button>`
        + `<span class="num">${esc(f.numero)}</span>${pos}`
        + `<button type="button" class="star" aria-pressed="${f.top25}"${lleno ? ' disabled' : ''} title="${f.top25 ? 'Quitar del Top' : 'Añadir al Top'}" aria-label="${f.top25 ? 'Quitar del Top' : 'Añadir al Top'} la foto ${esc(f.numero)}">${ICON_STAR}</button>`
        + `<button type="button" class="ed${f.descripcion ? ' con' : ''}" title="${f.descripcion ? 'Editar descripción' : 'Añadir descripción'}" aria-label="Descripción de la foto ${esc(f.numero)}">${ICON_EDIT}</button>`
        + `<span class="chk">${ICON_CHECK}</span></div>`;
    }

    _pintarLista(trabajos) {
      if (!this._fotos.size) {
        this._lista.innerHTML = '<div class="vacio">Todavía no hay fotos en la colección.</div>';
        return;
      }
      const fotos = [...this._fotos.values()];
      const topSec = `<section class="sec" data-sec="__top__"><div class="sec-h"><h3>Top ${MAX_TOP}</h3><span class="n">${this._top.length} de ${MAX_TOP}</span></div>`
        + `<div class="rej">${this._top.map(id => this._tarjeta(this._fotos.get(id))).join('') || '<div class="tl-vacio">Marca fotos con la estrella.</div>'}</div></section>`;
      const secs = trabajos.map(t => {
        const cab = this._renombrando === t.nombre
          ? `<form data-t="${esc(t.nombre)}"><input type="text" value="${esc(t.nombre)}" aria-label="Nuevo nombre"><button type="submit" class="btn pri">Aceptar</button><button type="button" class="btn can">Cancelar</button></form>`
          : `<h3>${esc(t.nombre)}</h3><span class="n">${t.n} foto${t.n === 1 ? '' : 's'}</span>`
            + `<button type="button" class="btn mini selt" data-t="${esc(t.nombre)}">Seleccionar todas</button>`
            + `<button type="button" class="btn mini ren" data-t="${esc(t.nombre)}">Renombrar</button>`
            + (t.nombre === SIN_CLASIFICAR ? '' : `<button type="button" class="btn mini desc" data-t="${esc(t.nombre)}">${this._desc.get(t.nombre) ? 'Editar descripción' : 'Añadir descripción'}</button>`);
        const d = t.nombre === SIN_CLASIFICAR ? '' : (this._desc.get(t.nombre) || '');
        const tarjetas = fotos.filter(f => f.trabajo === t.nombre).map(f => this._tarjeta(f)).join('');
        return `<section class="sec" data-sec="${esc(t.nombre)}"><div class="sec-h">${cab}</div>${d ? `<p class="sec-d">${esc(d)}</p>` : ''}<div class="rej">${tarjetas}</div></section>`;
      }).join('');
      this._lista.innerHTML = topSec + secs;
      const inp = this._lista.querySelector('form input');
      if (inp) { inp.focus(); inp.select(); }
    }

    _pintarTop() {
      this._$('.cnt').textContent = `${this._top.length}/${MAX_TOP}`;
      if (!this._top.length) {
        this._tl.innerHTML = '<li class="tl-vacio" style="display:block;cursor:default">Marca fotos con la estrella para añadirlas.</li>';
        return;
      }
      const ult = this._top.length - 1;
      this._tl.innerHTML = this._top.map((id, i) => {
        const f = this._fotos.get(id);
        return `<li draggable="true" data-id="${esc(id)}"><span class="p">${i + 1}</span>`
          + `<img src="${esc(thumbUrl(f.imagen))}" alt="" loading="lazy" draggable="false">`
          + `<span class="d"><b>${esc(f.numero)}</b><span>${esc(f.trabajo)}</span></span>`
          + `<span class="a"><button type="button" data-acc="sube" aria-label="Subir"${i === 0 ? ' disabled' : ''}>↑</button>`
          + `<button type="button" data-acc="baja" aria-label="Bajar"${i === ult ? ' disabled' : ''}>↓</button>`
          + `<button type="button" data-acc="quita" aria-label="Quitar del Top">×</button></span></li>`;
      }).join('');
    }

    _pintarAccion(trabajos) {
      const acc = this._$('.acc');
      acc.hidden = this._sel.size === 0;
      if (acc.hidden) return;
      this._$('.acc-n').textContent = `${this._sel.size} seleccionada${this._sel.size === 1 ? '' : 's'}`;
      const dest = this._$('.dest');
      const prev = dest.value;
      dest.innerHTML = trabajos.map(t => `<option value="${esc(t.nombre)}">${esc(t.nombre)}</option>`).join('')
        + (trabajos.some(t => t.nombre === SIN_CLASIFICAR) ? '' : `<option value="${SIN_CLASIFICAR}">${SIN_CLASIFICAR}</option>`)
        + `<option value="${NUEVO}">Trabajo nuevo…</option>`;
      if ([...dest.options].some(o => o.value === prev)) dest.value = prev;
      this._$('.nuevo').hidden = dest.value !== NUEVO;
    }

    _aplicarFiltro() {
      const f = this._filtro, q = this._busca;
      this._lista.querySelectorAll('.sec').forEach(sec => {
        const s = sec.getAttribute('data-sec');
        const visible = f === '' ? s !== '__top__' : s === f;
        sec.hidden = !visible;
        sec.style.display = visible ? '' : 'none';
      });
      this._lista.querySelectorAll('.t').forEach(t => {
        t.classList.toggle('oculta', !!q && !t.getAttribute('data-num').includes(q));
      });
    }

    _actualizarBarra() {
      const n = this._cambios().length + this._cambiosProyectos().n;
      const gua = this._$('.gua');
      gua.disabled = n === 0 || this._guardando;
      gua.textContent = n ? `Guardar cambios (${n})` : 'Guardar cambios';
      const tr = this._trabajos();
      const sin = tr.find(t => t.nombre === SIN_CLASIFICAR);
      this._$('.resumen').textContent = `${this._fotos.size} fotos · ${tr.filter(t => t.nombre !== SIN_CLASIFICAR).length} trabajos`
        + (sin ? ` · ${sin.n} sin clasificar` : '') + ` · Top ${this._top.length}/${MAX_TOP} · v${VERSION}`;
    }
  }

  customElements.define(TAG, MgGestor);
})();
