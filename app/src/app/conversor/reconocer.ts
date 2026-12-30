import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Block, Worker } from 'tesseract.js';
import { moda } from './renglones';
import { Linea, Palabra } from './tipos';

export type IdiomaOcr = 'spa' | 'eng';

export interface PedidoOcr {
  idioma: IdiomaOcr;
  /** Corta el trabajo a mitad de camino. */
  corte: AbortSignal;
}

export interface PaginaReconocida {
  palabras: Palabra[];
  ancho: number;
  alto: number;
  /** Parte de la hoja cubierta de tinta: distingue una lámina de una hoja en blanco. */
  tinta: number;
}

/** Lado largo de la imagen que se le da al reconocedor: más grande tarda más y no lee mejor. */
const LADO = 2600;

const mediana = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

/** Errores que se repiten en los diálogos: "—i¡Qué" y "—dMira". */
const limpiar = (t: string) =>
  t
    .replace(/^—[\p{Ll}:<]{1,2}(?=[¿¡])/u, '—')
    .replace(/^—\p{Ll}(?=\p{Lu}\p{Ll})/u, '—')
    .replace(/\.{3,}/g, '…');

/**
 * Pasa lo reconocido a palabras medidas en puntos, como las de un PDF con texto.
 * Endereza la hoja, porque un escaneo torcido corre las sangrías.
 */
export function palabrasDe(
  bloques: Block[],
  escala: number,
  ancho: number,
  alto: number,
): Palabra[] {
  const todas = bloques.flatMap((b) => b.paragraphs).flatMap((p) => p.lines);
  // en una hoja bien leída un renglón dudoso es texto corto; en una mala son manchas o dibujos
  const minimo = mediana(todas.map((l) => l.confidence)) > 80 ? 20 : 55;
  const lineas = todas.filter((l) => l.confidence > minimo && l.text.trim());
  const giro = mediana(
    lineas
      .filter((l) => l.bbox.x1 - l.bbox.x0 > 0.3 * ancho * escala)
      .map((l) => (l.baseline.y1 - l.baseline.y0) / (l.baseline.x1 - l.baseline.x0 || 1)),
  );
  return lineas.flatMap((l) => {
    const { baseline: b, rowAttributes: r } = l;
    const tam = r.rowHeight / escala;
    const palabras = l.words
      .filter((w) => w.text.trim())
      .map((w) => ({ ...w.bbox, texto: w.text }));
    // la raya de diálogo va pegada a lo que sigue
    if (palabras.length > 1 && /^[—–-]$/.test(palabras[0].texto.trim())) {
      const [raya, primera] = palabras.splice(0, 2);
      palabras.unshift({ ...primera, x0: raya.x0, texto: `—${primera.texto}` });
    }
    if (!palabras.length || !(tam > 0)) return [];
    const medio = (b.x0 + b.x1) / 2;
    const base = ((b.y0 + b.y1) / 2 - giro * (medio - (ancho * escala) / 2)) / escala;
    const corrida = (giro * ((b.y0 + b.y1) / 2 - (alto * escala) / 2)) / escala;
    return palabras.map((w, i) => ({
      texto: limpiar(w.texto.trim()),
      x0: w.x0 / escala + corrida,
      // que siempre quede un espacio: el reconocedor ya separó las palabras
      x1: Math.min(w.x1 / escala, (palabras[i + 1]?.x0 ?? Infinity) / escala - 0.2 * tam) + corrida,
      top: base - 0.78 * tam,
      bottom: base + 0.22 * tam,
      tam,
      negrita: false,
      cursiva: false,
    }));
  });
}

/** El tamaño medido baila de un renglón a otro: lo que se parece al cuerpo pasa a ser cuerpo. */
export function emparejar(paginas: Palabra[][]): number {
  const cuerpo = moda(
    paginas.flat().flatMap((p) => Array<number>(p.texto.length).fill(p.tam)),
    0.5,
  );
  for (const p of paginas.flat()) if (Math.abs(p.tam - cuerpo) < 0.13 * cuerpo) p.tam = cuerpo;
  return cuerpo;
}

/** Cada hoja se apoyó distinto en el escáner: lleva todas al mismo margen izquierdo. */
export function alinear(paginas: Linea[][]): void {
  const margenes = paginas.map((ls) =>
    ls.length < 8 || ls.some((l) => l.columna)
      ? null
      : moda(
          ls.map((l) => l.x0),
          2,
        ),
  );
  const conMargen = margenes.filter((m) => m !== null);
  if (!conMargen.length) return;
  const comun = mediana(conMargen);
  paginas.forEach((ls, n) => {
    const corrida = comun - (margenes[n] ?? comun);
    for (const l of ls) {
      l.x0 += corrida;
      l.x1 += corrida;
    }
  });
}

function cuantaTinta(lienzo: HTMLCanvasElement): number {
  const chico = document.createElement('canvas');
  chico.width = chico.height = 100;
  const c = chico.getContext('2d')!;
  c.drawImage(lienzo, 0, 0, 100, 100);
  const { data } = c.getImageData(0, 0, 100, 100);
  const grises = Array.from({ length: 1e4 }, (_, i) => data[i * 4 + 1]);
  const papel = [...grises].sort((a, b) => a - b)[8500];
  return grises.filter((g) => g < papel - 50).length / 1e4;
}

/** Cuántas hojas leer a la vez sin ahogar al aparato: cada lector ocupa bastante memoria. */
function cuantosLectores(): number {
  const chico = matchMedia('(pointer: coarse)').matches;
  return Math.max(1, Math.min(chico ? 2 : 4, (navigator.hardwareConcurrency || 2) - 1));
}

/** Lee el texto de las páginas pedidas. Todo corre en el navegador: el libro no sale de acá. */
export async function reconocer(
  doc: PDFDocumentProxy,
  numeros: number[],
  { idioma, corte }: PedidoOcr,
  progreso: (parte: number) => void,
): Promise<Map<number, PaginaReconocida>> {
  const { createWorker } = (await import('tesseract.js')).default;
  const ruta = (s: string) => new URL(`tesseract/${s}`, document.baseURI).href;
  const salida = new Map<number, PaginaReconocida>();
  const cola = [...numeros];
  const lectores: Worker[] = [];
  const terminar = () => Promise.all(lectores.splice(0).map((l) => l.terminate()));

  const trabajar = async () => {
    const lector = await createWorker(idioma, 1, {
      workerPath: ruta('worker.min.js'),
      corePath: ruta('nucleo'),
      langPath: ruta('idiomas'),
      workerBlobURL: false,
    });
    lectores.push(lector);
    const lienzo = document.createElement('canvas');
    for (let n = cola.shift(); n !== undefined; n = cola.shift()) {
      corte.throwIfAborted();
      const pagina = await doc.getPage(n + 1);
      const { width, height } = pagina.getViewport({ scale: 1 });
      // hay escaneos que declaran hojas de dos metros: se llevan a una medida de libro
      const normal = height > 400 && height < 1300 ? 1 : 700 / height;
      const [ancho, alto] = [width * normal, height * normal];
      const escala = LADO / Math.max(ancho, alto);
      const viewport = pagina.getViewport({ scale: escala * normal });
      lienzo.width = viewport.width;
      lienzo.height = viewport.height;
      // con la intención de imprimir sigue dibujando aunque la pestaña quede atrás
      await pagina.render({ canvas: lienzo, viewport, intent: 'print' }).promise;
      corte.throwIfAborted();
      const { data } = await lector.recognize(lienzo, {}, { blocks: true, text: false });
      salida.set(n, {
        palabras: palabrasDe(data.blocks ?? [], escala, ancho, alto),
        ancho,
        alto,
        tinta: cuantaTinta(lienzo),
      });
      pagina.cleanup();
      progreso(salida.size / numeros.length);
    }
  };

  // terminar un lector deja su promesa colgada: el corte tiene que ganar la carrera
  const cortado = new Promise<never>((_, falla) =>
    corte.addEventListener('abort', () => falla(corte.reason), { once: true }),
  );
  const cuantos = Math.min(cuantosLectores(), numeros.length);
  try {
    corte.throwIfAborted();
    await Promise.race([Promise.all(Array.from({ length: cuantos }, trabajar)), cortado]);
  } finally {
    cola.length = 0;
    await terminar();
  }
  return salida;
}
