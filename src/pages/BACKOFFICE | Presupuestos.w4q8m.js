// =====================================================
// PAGE CODE — Backoffice Marisa v3.0
// Página: Backoffice | Presupuestos
// Widget: #htmlPresupuestos
// v3.0: + uploadImage (subida de imagen al Media Manager)
// v2.9: + generateWordProforma (.docx real via backend)
// v2.8: + currentBudgetId tracking para vincular proveedor↔cliente
// v2.7: + generateWordPresupuesto (.docx real via backend)
// v2.6: + getProforma (cargar proforma en formulario)
// =====================================================

import {
  testPing, buscarContactos, crearContacto, actualizarContacto,
  generarPresupuesto, enviarPresupuesto, convertirAFactura,
  generarFacturaDirecta, listarPresupuestos, actualizarEstadoPresupuesto,
  obtenerPresupuesto, duplicarPresupuesto, actualizarPresupuesto, borrarPresupuesto,
  generarPDF, generarPDFDesdeCMS, generarExcel, generarExcelDesdeCMS,
  generarProforma, listarProformas,
  generarWordPresupuesto,
  generarWordProforma
} from 'backend/marisaBilling.web';

import {
  listarPresupuestosProveedor,
  obtenerPartidasProveedorParaPresupuesto
} from 'backend/supplierQuotes.web';

import {
  subirImagenPresupuesto
} from 'backend/mediaUpload.web';

const TAG = '[MarisaBridge]';
const W = '#htmlPresupuestos';

// ─── v2.8: ID del presupuesto cliente activo en memoria ───
let currentBudgetId = null;

function send(type, data = {}) {
  $w(W).postMessage({ type, ...data });
}

$w.onReady(function () {
  $w(W).onMessage(async (event) => {
    try {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ready') { console.log(`${TAG} Widget listo`); return; }

      if (msg.type === 'ping') {
        send('pong', { payload: await testPing() }); return;
      }

      if (msg.type === 'searchContacts') {
        const res = await buscarContactos({ termino: msg.termino || '' });
        send('contactResults', { payload: res }); return;
      }

      if (msg.type === 'createContact') {
        const isUpdate = !!msg.contactId;
        const params = {
          nombre: msg.nombre || '', apellido: msg.apellido || '',
          email: msg.email || '', telefono: msg.telefono || '',
          empresa: msg.empresa || '', nif: msg.nif || '',
          personaContacto: msg.personaContacto || '', notas: msg.notas || '',
          direccion: msg.direccion || ''
        };
        let res;
        if (isUpdate) { params.contactId = msg.contactId; res = await actualizarContacto(params); }
        else { res = await crearContacto(params); }
        send(res?.ok ? 'contactCreated' : 'contactError', { payload: res });
        return;
      }

      if (msg.type === 'generateQuote') {
        let contactId = msg.contactId || '';
        if (!contactId && msg.contactName) {
          const parts = (msg.contactName || '').split(' ');
          const cr = await crearContacto({
            nombre: parts[0] || '', apellido: parts.slice(1).join(' ') || '',
            email: msg.email || '', telefono: msg.contactPhone || '',
            empresa: msg.empresa || '', nif: msg.nif || ''
          });
          if (cr?.ok && cr.contactId) { contactId = cr.contactId; send('contactCreated', { payload: cr }); }
        }
        const res = await generarPresupuesto({
          contactId, email: msg.email || '', contactName: msg.contactName || '',
          contactPhone: msg.contactPhone || '', empresa: msg.empresa || '',
          direccion: msg.direccion || '', nif: msg.nif || '',
          titulo: msg.titulo || '', partidas: msg.partidas || [],
          descuento: msg.descuento || 0,
          descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          notas: msg.notas || '', validezDias: msg.validezDias || 30,
          idPresupuestoBase: msg.idPresupuestoBase || null
        });

        if (res?.ok && res.cmsId) {
          currentBudgetId = res.cmsId;
          console.log(`${TAG} 📌 currentBudgetId = ${currentBudgetId} (nuevo)`);
        }

        send(res?.ok ? 'quoteCreated' : 'quoteError', { payload: res });
        return;
      }

      if (msg.type === 'sendQuote') {
        const res = await enviarPresupuesto({
          quoteId: msg.quoteId, quoteVersion: msg.quoteVersion || 1,
          contactId: msg.contactId || '', contactName: msg.contactName || '',
          email: msg.email || '', telefono: msg.telefono || '',
          empresa: msg.empresa || '', nif: msg.nif || '',
          personaContacto: msg.personaContacto || '', direccion: msg.direccion || '',
          titulo: msg.titulo || '', partidas: msg.partidas || [],
          descuento: msg.descuento || 0,
          descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          notas: msg.notas || '', validezDias: msg.validezDias || 30,
          idPresupuesto: msg.idPresupuesto || '', version: msg.version || 1
        });
        send(res?.ok ? 'quoteSent' : 'quoteSendError', { payload: res });
        return;
      }

      if (msg.type === 'convertToInvoice') {
        const res = await convertirAFactura({ quoteId: msg.quoteId });
        send(res?.ok ? 'invoiceReady' : 'invoiceError', { payload: res });
        return;
      }

      if (msg.type === 'generateInvoice') {
        let contactId = msg.contactId || '';
        if (!contactId && msg.contactName) {
          const parts = (msg.contactName || '').split(' ');
          const cr = await crearContacto({
            nombre: parts[0] || '', apellido: parts.slice(1).join(' ') || '',
            email: msg.email || '', telefono: msg.contactPhone || '',
            empresa: msg.empresa || ''
          });
          if (cr?.ok) contactId = cr.contactId;
        }
        const res = await generarFacturaDirecta({
          contactId, email: msg.email || '', contactName: msg.contactName || '',
          contactPhone: msg.contactPhone || '', empresa: msg.empresa || '',
          partidas: msg.partidas || [], totalConIVA: msg.totalConIVA || 0,
          descuento: msg.descuento || 0,
          descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          titulo: msg.titulo || '', notas: msg.notas || '', metodoPago: msg.metodoPago || ''
        });
        send(res?.ok ? 'invoiceReady' : 'invoiceError', { payload: res });
        return;
      }

      if (msg.type === 'listQuotes') {
        const res = await listarPresupuestos({
          estado: msg.estado || 'todos', fechaDesde: msg.fechaDesde || null,
          fechaHasta: msg.fechaHasta || null, busqueda: msg.busqueda || ''
        });
        send('quotesList', { payload: res });
        return;
      }

      if (msg.type === 'getQuote') {
        currentBudgetId = msg.cmsId;
        console.log(`${TAG} 📌 currentBudgetId = ${currentBudgetId} (cargado)`);

        const res = await obtenerPresupuesto({ cmsId: msg.cmsId });
        send('quoteLoaded', { payload: res });
        return;
      }

      if (msg.type === 'deleteQuote') {
        const res = await borrarPresupuesto({ cmsId: msg.cmsId });
        send(res?.ok ? 'quoteDeleted' : 'deleteError', { payload: res });
        return;
      }

      if (msg.type === 'updateQuote') {
        if (msg.cmsId) {
          currentBudgetId = msg.cmsId;
          console.log(`${TAG} 📌 currentBudgetId = ${currentBudgetId} (update)`);
        }

        const res = await actualizarPresupuesto({
          cmsId: msg.cmsId, titulo: msg.titulo || '', partidas: msg.partidas || [],
          descuento: msg.descuento || 0, descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          notas: msg.notas || '', validezDias: msg.validezDias || 30,
          contactName: msg.contactName || '', contactEmail: msg.email || '',
          contactPhone: msg.contactPhone || '', empresa: msg.empresa || '', nif: msg.nif || ''
        });
        send(res?.ok ? 'quoteUpdated' : 'quoteError', { payload: res });
        return;
      }

      if (msg.type === 'updateQuoteStatus') {
        const res = await actualizarEstadoPresupuesto({ cmsId: msg.cmsId, nuevoEstado: msg.nuevoEstado });
        send(res?.ok ? 'statusUpdated' : 'statusError', { payload: res });
        return;
      }

      if (msg.type === 'duplicateQuote') {
        const res = await duplicarPresupuesto({
          cmsId: msg.cmsId, nuevoContactId: msg.nuevoContactId || '',
          nuevoContactName: msg.nuevoContactName || '', nuevoEmail: msg.nuevoEmail || '',
          nuevoPhone: msg.nuevoPhone || '', nuevaEmpresa: msg.nuevaEmpresa || '',
          nuevoNif: msg.nuevoNif || ''
        });
        send(res?.ok ? 'quoteDuplicated' : 'quoteError', { payload: res });
        return;
      }

      if (msg.type === 'generatePDF') {
        const res = await generarPDF({
          contactName: msg.contactName || '', email: msg.email || '',
          telefono: msg.telefono || '', empresa: msg.empresa || '',
          nif: msg.nif || '', personaContacto: msg.personaContacto || '',
          direccion: msg.direccion || '', titulo: msg.titulo || '',
          partidas: msg.partidas || [], descuento: msg.descuento || 0,
          descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          notas: msg.notas || '', validezDias: msg.validezDias || 30,
          idPresupuesto: msg.idPresupuesto || '', version: msg.version || 1
        });
        send(res?.ok ? 'pdfReady' : 'pdfError', { payload: res });
        return;
      }

      if (msg.type === 'generatePDFFromCMS') {
        const res = await generarPDFDesdeCMS({ cmsId: msg.cmsId });
        send(res?.ok ? 'pdfReady' : 'pdfError', { payload: res });
        return;
      }

      if (msg.type === 'generateExcel') {
        const res = await generarExcel({
          contactName: msg.contactName || '', empresa: msg.empresa || '',
          titulo: msg.titulo || '', partidas: msg.partidas || [],
          descuento: msg.descuento || 0, descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          notas: msg.notas || '', idPresupuesto: msg.idPresupuesto || '', version: msg.version || 1
        });
        send(res?.ok ? 'excelReady' : 'excelError', { payload: res });
        return;
      }

      if (msg.type === 'generateExcelFromCMS') {
        const res = await generarExcelDesdeCMS({ cmsId: msg.cmsId });
        send(res?.ok ? 'excelReady' : 'excelError', { payload: res });
        return;
      }

      // ─── GENERAR WORD PRESUPUESTO (.docx) ───
      if (msg.type === 'generateWordPresupuesto') {
        console.log(`${TAG} 📝 Word Presupuesto: ${msg.titulo}`);
        const res = await generarWordPresupuesto({
          contactName: msg.contactName || '', email: msg.email || '',
          telefono: msg.telefono || '', empresa: msg.empresa || '',
          nif: msg.nif || '', personaContacto: msg.personaContacto || '',
          direccion: msg.direccion || '', titulo: msg.titulo || '',
          partidas: msg.partidas || [], descuento: msg.descuento || 0,
          descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          notas: msg.notas || '', validezDias: msg.validezDias || 30,
          idPresupuesto: msg.idPresupuesto || '', version: msg.version || 1
        });
        send(res?.ok ? 'wordReady' : 'wordError', { payload: res });
        return;
      }

      // ─── GENERAR WORD PROFORMA (.docx) ───
      if (msg.type === 'generateWordProforma') {
        console.log(`${TAG} 📝 Word Proforma: ${msg.titulo}`);
        const res = await generarWordProforma({
          contactName: msg.contactName || '', email: msg.email || '',
          telefono: msg.telefono || '', empresa: msg.empresa || '',
          nif: msg.nif || '', direccion: msg.direccion || '',
          titulo: msg.titulo || '', partidas: msg.partidas || [],
          descuento: msg.descuento || 0,
          descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          notas: msg.notas || '', validezDias: msg.validezDias || 30,
          idProforma: msg.idProforma || ''
        });
        send(res?.ok ? 'wordProformaReady' : 'wordProformaError', { payload: res });
        return;
      }

      if (msg.type === 'getTarifasInteriorismo') {
        try {
          const { default: wixData } = await import('wix-data');
          const result = await wixData.query('InteriorismoPricing')
            .ascending('orden').find({ suppressAuth: true });
          send('tarifasInteriorismoLoaded', { payload: { ok: true, tramos: result.items } });
        } catch (err) {
          send('tarifasInteriorismoLoaded', { payload: { ok: false, error: err.message } });
        }
        return;
      }

      if (msg.type === 'listSupplierQuotes') {
        const res = await listarPresupuestosProveedor({
          filtroEstado: msg.filtroEstado || '', filtroNombre: msg.filtroNombre || ''
        });
        send(res?.ok ? 'supplierQuotesList' : 'supplierQuoteError', { payload: res });
        return;
      }

      // v2.8: pasar currentBudgetId al backend para vincular proveedor↔cliente
      if (msg.type === 'getSupplierItemsForQuote') {
        console.log(`${TAG} 🔗 Cargar partidas proveedor: ${msg.cmsId} → budgetId: ${currentBudgetId}`);
        const res = await obtenerPartidasProveedorParaPresupuesto({
          cmsId: msg.cmsId,
          margenPct: msg.margenPct || 0,
          budgetId: currentBudgetId || ''
        });
        send(res?.ok ? 'supplierItemsReady' : 'supplierQuoteError', { payload: res });
        return;
      }

      // ─── v3.0: SUBIR IMAGEN AL MEDIA MANAGER ───
      if (msg.type === 'uploadImage') {
        console.log(`${TAG} 🖼️ Subiendo imagen: ${msg.filename}`);
        const res = await subirImagenPresupuesto({
          base64: msg.base64 || '',
          mimeType: msg.mimeType || 'image/jpeg',
          filename: msg.filename || 'imagen.jpg'
        });
        send(res?.ok ? 'imageUploaded' : 'imageUploadError', { payload: res });
        return;
      }

      // ─── PROFORMAS ───
      if (msg.type === 'generateProforma') {
        console.log(`${TAG} 📑 Proforma: ${msg.titulo}`);
        let contactId = msg.contactId || '';
        if (!contactId && msg.contactName) {
          const parts = (msg.contactName || '').split(' ');
          const cr = await crearContacto({
            nombre: parts[0] || '', apellido: parts.slice(1).join(' ') || '',
            email: msg.email || '', telefono: msg.contactPhone || '',
            empresa: msg.empresa || '', nif: msg.nif || ''
          });
          if (cr?.ok && cr.contactId) { contactId = cr.contactId; send('contactCreated', { payload: cr }); }
        }
        const res = await generarProforma({
          contactId, email: msg.email || '', contactName: msg.contactName || '',
          contactPhone: msg.contactPhone || '', empresa: msg.empresa || '',
          direccion: msg.direccion || '', nif: msg.nif || '',
          titulo: msg.titulo || '', partidas: msg.partidas || [],
          descuento: msg.descuento || 0,
          descuentoGeneralPct: msg.descuentoGeneralPct || 0,
          notas: msg.notas || '', validezDias: msg.validezDias || 30,
          presupuestoOrigenId: msg.presupuestoOrigenId || ''
        });
        send(res?.ok ? 'proformaCreated' : 'proformaError', { payload: res });
        return;
      }

      if (msg.type === 'listProformas') {
        const res = await listarProformas({
          estado: msg.estado || 'todos', busqueda: msg.busqueda || ''
        });
        send('proformasList', { payload: res });
        return;
      }

      // ─── OBTENER PROFORMA (cargar en formulario) ───
      if (msg.type === 'getProforma') {
        console.log(`${TAG} 📂 Cargar proforma: ${msg.cmsId}`);
        const res = await obtenerPresupuesto({ cmsId: msg.cmsId });
        send('proformaLoaded', { payload: res, idProforma: msg.idProforma || '' });
        return;
      }

      console.warn(`${TAG} ⚠️ Tipo desconocido: ${msg.type}`);

    } catch (error) {
      console.error(`${TAG} ❌ Error:`, error);
      send('error', { message: error.message });
    }
  });

  console.log(`${TAG} ✅ v3.0 listo`);
});
