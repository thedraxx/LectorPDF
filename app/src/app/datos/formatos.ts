import { Ficha, Formato } from './libro';

/** Reconoce el formato por el contenido, no por la extensión. */
export function detectarFormato(datos: ArrayBuffer): Formato | null {
  const inicio = new TextDecoder('latin1').decode(datos.slice(0, 1024));
  if (inicio.includes('%PDF-')) return 'pdf';
  if (inicio.startsWith('PK') && inicio.includes('application/epub+zip')) return 'epub';
  return null;
}

export async function abrirPdf(datos: ArrayBuffer) {
  const pdfjs = await import('pdfjs-dist');
  const base = new URL('pdfjs/', document.baseURI).href;
  pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  const tarea = pdfjs.getDocument({
    // pdf.js se queda con el buffer: se le pasa una copia
    data: new Uint8Array(datos.slice(0)),
    cMapUrl: base + 'cmaps/',
    standardFontDataUrl: base + 'standard_fonts/',
    wasmUrl: base + 'wasm/',
    iccUrl: base + 'iccs/',
  });
  return { pdfjs, tarea, doc: await tarea.promise };
}

export async function abrirEpub(datos: ArrayBuffer) {
  const { default: ePub } = await import('epubjs');
  const libro = ePub(datos.slice(0));
  // epub.js no rechaza `ready` si el archivo está roto: avisa por este evento
  await Promise.race([
    // `opened` llega cuando terminó de preparar estilos e imágenes: antes no se puede cerrar
    Promise.all([libro.ready, libro.opened]),
    new Promise((_, falla) => libro.on('openFailed', (e: unknown) => falla(e))),
  ]);
  return libro;
}

export async function leerFicha(datos: ArrayBuffer, formato: Formato): Promise<Ficha> {
  return formato === 'pdf' ? fichaPdf(datos) : fichaEpub(datos);
}

async function fichaPdf(datos: ArrayBuffer): Promise<Ficha> {
  const { doc, tarea } = await abrirPdf(datos);
  try {
    const { info } = (await doc.getMetadata()) as { info: { Title?: string; Author?: string } };
    const pagina = await doc.getPage(1);
    const escala = 400 / pagina.getViewport({ scale: 1 }).width;
    const viewport = pagina.getViewport({ scale: escala });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await pagina.render({ canvas, viewport }).promise;
    const tapa = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    return {
      titulo: info.Title?.trim() ?? '',
      autor: info.Author?.trim() ?? '',
      tapa: tapa ?? undefined,
    };
  } finally {
    await tarea.destroy();
  }
}

async function fichaEpub(datos: ArrayBuffer): Promise<Ficha> {
  const libro = await abrirEpub(datos);
  try {
    const { title, creator } = await libro.loaded.metadata;
    const url = await libro.coverUrl().catch(() => null);
    const tapa = url ? await fetch(url).then((r) => r.blob()) : undefined;
    return { titulo: title?.trim() ?? '', autor: creator?.trim() ?? '', tapa };
  } finally {
    libro.destroy();
  }
}
