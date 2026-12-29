import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { buscarTapa, tituloUtil } from './tapa-automatica';
import { EntradaIndice, Ficha, Formato } from './libro';

/** Reconoce el formato por el contenido, no por la extensión. */
export function detectarFormato(datos: ArrayBuffer): Formato | null {
  const inicio = new TextDecoder('latin1').decode(datos.slice(0, 1024));
  if (inicio.includes('%PDF-')) return 'pdf';
  if (inicio.startsWith('PK') && inicio.includes('application/epub+zip')) return 'epub';
  return null;
}

export async function abrirPdf(
  datos: ArrayBuffer,
  opciones: { fontExtraProperties?: boolean } = {},
) {
  const pdfjs = await import('pdfjs-dist');
  const base = new URL('pdfjs/', document.baseURI).href;
  pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  const tarea = pdfjs.getDocument({
    ...opciones,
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
    const lienzo = await dibujarTapa(pagina);
    const tapa = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.85));
    return {
      titulo: tituloUtil(info.Title ?? ''),
      autor: info.Author?.trim() ?? '',
      tapa: tapa ?? undefined,
    };
  } finally {
    await tarea.destroy();
  }
}

async function dibujarTapa(pagina: PDFPageProxy): Promise<HTMLCanvasElement> {
  const base = pagina.getViewport({ scale: 1 }).width;
  const dibujar = async (ancho: number) => {
    const viewport = pagina.getViewport({ scale: ancho / base });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await pagina.render({ canvas, viewport }).promise;
    return canvas;
  };
  // la búsqueda se hace en chico; después se dibuja con la definición que pida el recorte
  const chico = await dibujar(300);
  const { data } = chico.getContext('2d')!.getImageData(0, 0, chico.width, chico.height);
  const caja = buscarTapa(data, chico.width, chico.height);
  if (!caja) return dibujar(700);
  const escala = Math.min(8, 700 / (caja.x1 - caja.x0));
  const grande = await dibujar(300 * escala);
  const recorte = document.createElement('canvas');
  // un píxel para adentro, para no dejar una línea del fondo
  recorte.width = (caja.x1 - caja.x0 - 2) * escala;
  recorte.height = (caja.bottom - caja.top - 2) * escala;
  const [x, y] = [(caja.x0 + 1) * escala, (caja.top + 1) * escala];
  recorte.getContext('2d')!.drawImage(grande, -x, -y);
  return recorte;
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

/** Página y altura a las que apunta un enlace interno. */
export async function resolverDestino(
  doc: PDFDocumentProxy,
  dest: unknown,
): Promise<{ indice: number; tope: number | null } | null> {
  const d = typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[] | null);
  if (d?.[0] == null) return null;
  type Ref = Parameters<PDFDocumentProxy['getPageIndex']>[0];
  const indice = typeof d[0] === 'number' ? d[0] : await doc.getPageIndex(d[0] as Ref);
  const modo = (d[1] as { name?: string } | undefined)?.name;
  const tope = modo === 'XYZ' ? d[3] : modo === 'FitH' ? d[2] : null;
  return { indice, tope: typeof tope === 'number' ? tope : null };
}

export async function leerIndicePdf(doc: PDFDocumentProxy): Promise<EntradaIndice[]> {
  type Nodo = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number];
  const salida: EntradaIndice[] = [];
  const recorrer = async (nodos: Nodo[], nivel: number): Promise<void> => {
    for (const nodo of nodos) {
      const d = await resolverDestino(doc, nodo.dest).catch(() => null);
      if (d) salida.push({ titulo: nodo.title, destino: String(d.indice + 1), nivel });
      await recorrer(nodo.items ?? [], nivel + 1);
    }
  };
  await recorrer((await doc.getOutline()) ?? [], 0);
  return salida;
}
