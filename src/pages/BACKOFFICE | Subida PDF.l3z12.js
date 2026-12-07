import { createUploadUrl, parseUploadedFile } from 'backend/egaelFileParser.web';

const TAG = '[egaelFileParserPage]';

$w.onReady(function () {
  const html = $w('#htmlFileParser');

  if (!html || typeof html.onMessage !== 'function') {
    console.error(`${TAG} #htmlFileParser no es un HtmlComponent válido.`);
    return;
  }

  html.onMessage(async (event) => {
    const data = event.data || {};
    const type = data.type;
    const payload = data.payload || {};

    try {
      switch (type) {
        case 'widget_ready':
          html.postMessage({
            type: 'host_ready',
            payload: { ok: true }
          });
          break;

        case 'request_upload_url': {
          const result = await createUploadUrl(payload.fileName, payload.mimeType);
          html.postMessage({
            type: 'upload_url_ready',
            payload: result
          });
          break;
        }

        case 'parse_uploaded_file': {
          const result = await parseUploadedFile(payload.fileUrl, payload.originalFileName);
          html.postMessage({
            type: 'parse_result',
            payload: result
          });
          break;
        }

        default:
          console.log(`${TAG} mensaje no gestionado:`, data);
      }
    } catch (error) {
      console.error(`${TAG} error:`, error);
      html.postMessage({
        type: 'parser_error',
        payload: {
          message: error?.message || 'Error no controlado'
        }
      });
    }
  });
});
