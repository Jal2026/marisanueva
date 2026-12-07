// =====================================================
// PAGE CODE — Tarifas Interiorismo v1.0
// Widget: #htmlTarifas
// Backend: interiorismoPricing.web.js
// =====================================================

import {
  obtenerTarifas,
  guardarTarifa,
  borrarTarifa
} from 'backend/interiorismoPricing.web';

const TAG = '[TarifasBridge]';
const W = '#htmlTarifas';

function send(type, data = {}) {
  $w(W).postMessage({ type, ...data });
}

$w.onReady(function () {
  $w(W).onMessage(async (event) => {
    try {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ready') {
        console.log(`${TAG} Widget tarifas listo`);
        return;
      }

      if (msg.type === 'getTarifas') {
        const res = await obtenerTarifas();
        send('tarifasLoaded', { payload: res });
        return;
      }

      if (msg.type === 'saveTarifa') {
        console.log(`${TAG} 💾 Guardar: ${msg.tarifa?.title}`);
        const res = await guardarTarifa(msg.tarifa);
        send(res?.ok ? 'tarifaSaved' : 'tarifaError', { payload: res });
        return;
      }

      if (msg.type === 'deleteTarifa') {
        console.log(`${TAG} 🗑️ Borrar: ${msg.itemId}`);
        const res = await borrarTarifa({ itemId: msg.itemId });
        send(res?.ok ? 'tarifaDeleted' : 'tarifaError', { payload: res });
        return;
      }

      console.warn(`${TAG} ⚠️ Tipo desconocido: ${msg.type}`);
    } catch (error) {
      console.error(`${TAG} ❌ Error:`, error);
      send('error', { message: error.message });
    }
  });

  console.log(`${TAG} ✅ v1.0 listo`);
});
