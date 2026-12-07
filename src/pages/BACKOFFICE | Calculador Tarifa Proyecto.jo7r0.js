// =====================================================
// PAGE CODE — Página Calculadora Tarifas Interiorismo
// Estudio de Interiorismo Marisa Gutiérrez
// =====================================================
// HTML Component ID: #htmlTarifas
// Patrón Kamisuite: widget → postMessage → pageCode → backend → postMessage
// =====================================================

import { obtenerTarifas } from 'backend/interiorismoPricing.web.js';

const TAG = '[PageTarifas]';
const html = $w('#htmlTarifas');

// ─── HELPER send ──────────────────────────────────────────────
function send(type, payload) {
  html.postMessage({ type, payload });
}

// ─── ESCUCHA DE MENSAJES DEL WIDGET ───────────────────────────
html.onMessage(async (event) => {
  const msg = event.data;
  if (!msg || !msg.type) return;
  console.log(`${TAG} mensaje recibido: ${msg.type}`);

  // ── READY ─────────────────────────────────────────────────
  if (msg.type === 'ready') {
    console.log(`${TAG} Widget listo`);
    return;
  }

  // ── CARGAR TARIFAS DESDE CMS ───────────────────────────────
  if (msg.type === 'getTarifasInteriorismo') {
    try {
      const res = await obtenerTarifas();
      send('tarifasInteriorismoLoaded', res);
    } catch (err) {
      console.error(`${TAG} Error cargando tarifas:`, err);
      send('tarifasInteriorismoLoaded', { ok: false, error: err.message });
    }
    return;
  }
});
