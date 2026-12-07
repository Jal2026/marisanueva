// ═══════════════════════════════════════════════════════
// mediaUpload.web.js v1.0
// Backend para subir imágenes desde HTML widget al Media Manager
// ═══════════════════════════════════════════════════════

import { Permissions, webMethod } from 'wix-web-module';
import { mediaManager } from 'wix-media-backend';

/**
 * subirImagenPresupuesto
 * Recibe base64 puro (sin prefijo data:...), mimeType y filename.
 * Sube al Media Manager y devuelve URL estática permanente.
 *
 * @param {Object} params
 * @param {string} params.base64    - Contenido en base64 puro
 * @param {string} params.mimeType  - Ej: 'image/jpeg', 'image/png'
 * @param {string} params.filename  - Ej: 'foto-salon.jpg'
 * @returns {Object} { ok, url, error }
 */
export const subirImagenPresupuesto = webMethod(
  Permissions.Anyone,
  async ({ base64, mimeType, filename }) => {
    try {
      if (!base64 || !mimeType || !filename) {
        return { ok: false, error: 'Faltan parámetros (base64, mimeType, filename)' };
      }

      const buffer = Buffer.from(base64, 'base64');

      const uploadResult = await mediaManager.upload(
        '/presupuestos-imagenes',
        buffer,
        filename,
        {
          mediaOptions: {
            mimeType: mimeType,
            mediaType: 'image'
          },
          metadataOptions: {
            isPrivate: false,
            isVisitorUpload: false
          }
        }
      );

      // fileUrl viene como "wix:image://v1/{fileName}/{originalName}"
      // Extraemos fileName para construir URL estática permanente
      const fileUrl = uploadResult.fileUrl || '';
      const match = fileUrl.match(/wix:image:\/\/v1\/([^/]+)\//);
      let staticUrl = '';

      if (match && match[1]) {
        staticUrl = 'https://static.wixstatic.com/media/' + match[1];
      } else {
        // Fallback: intentar con el fileName directo del resultado
        staticUrl = 'https://static.wixstatic.com/media/' + (uploadResult.fileName || '');
      }

      console.log('[mediaUpload] ✅ Imagen subida:', filename, '→', staticUrl);
      return { ok: true, url: staticUrl };

    } catch (err) {
      console.error('[mediaUpload] ❌ Error subiendo imagen:', err);
      return { ok: false, error: err.message || 'Error desconocido' };
    }
  }
);