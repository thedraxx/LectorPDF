import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Block, Word, Worker } from 'tesseract.js';
import { moda } from './renglones';
import { Hoja, buscarAlzado, buscarFotos, buscarGuias, enGrises } from './tinta';
import { Caja, Linea, Palabra } from './tipos';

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
  fotos: { caja: Caja; datos: Uint8Array }[];
}

/** Una palabra con el número de una nota pegado: "hakama[1],". */
export interface Llamada {
  antes: string;
  marca: string;
  despues: string;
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
  llamadas?: Map<Word, Llamada>,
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
      .map((w) => ({
        ...w.bbox,
        texto: w.text,
        llamada: llamadas?.get(w),
      }));
    // la raya de diálogo va pegada a lo que sigue
    if (palabras.length > 1 && /^[—–-]$/.test(palabras[0].texto.trim())) {
      const [raya, primera] = palabras.splice(0, 2);
      palabras.unshift({ ...primera, x0: raya.x0, texto: `—${primera.texto}` });
    }
    if (!palabras.length || !(tam > 0)) return [];
    const medio = (b.x0 + b.x1) / 2;
    const base = ((b.y0 + b.y1) / 2 - giro * (medio - (ancho * escala) / 2)) / escala;
    const corrida = (giro * ((b.y0 + b.y1) / 2 - (alto * escala) / 2)) / escala;
    return palabras.flatMap((w, i): Palabra[] => {
      const x0 = w.x0 / escala + corrida;
      // que siempre quede un espacio: el reconocedor ya separó las palabras
      const x1 =
        Math.min(w.x1 / escala, (palabras[i + 1]?.x0 ?? Infinity) / escala - 0.2 * tam) + corrida;
      const comun = {
        x0,
        x1,
        top: base - 0.78 * tam,
        bottom: base + 0.22 * tam,
        tam,
        negrita: false,
        cursiva: false,
      };
      if (!w.llamada) return [{ ...comun, texto: limpiar(w.texto.trim()) }];
      const { antes, marca, despues } = w.llamada;
      const medio = x0 + (antes ? 0.8 * (x1 - x0) : 0);
      const alzada = { tam: 0.6 * tam, top: base - 0.8 * tam, bottom: base - 0.2 * tam };
      return [
        { ...comun, x1: medio, texto: limpiar(antes) },
        { ...comun, ...alzada, x0: medio, x1, texto: marca },
        { ...comun, x0: x1, texto: despues },
      ].filter((p) => p.texto);
    });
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

/**
 * Los números de las notas son tan chicos que se leen como letras sueltas ("hakamal!!!"). Los
 * busca por su altura en el renglón y los lee de nuevo, ampliados y sabiendo que son números.
 */
async function leerLlamadas(
  lector: Worker,
  lienzo: HTMLCanvasElement,
  hoja: Hoja,
  bloques: Block[],
): Promise<Map<Word, Llamada>> {
  const salida = new Map<Word, Llamada>();
  const candidatas: { w: Word; zona: Caja; fila: number; base: number }[] = [];
  for (const l of bloques.flatMap((b) => b.paragraphs).flatMap((p) => p.lines)) {
    if (l.confidence < 60) continue;
    const { x0, y0, x1, y1 } = l.baseline;
    const base = (x: number) => y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
    const fila = l.rowAttributes.rowHeight;
    l.words.forEach((w, i) => {
      const alzado = [...w.symbols]
        .reverse()
        .find(
          (s) => s.bbox.y1 < base(s.bbox.x0) - 0.13 * fila && s.bbox.y1 - s.bbox.y0 > 0.28 * fila,
        );
      if (!alzado) return;
      const limites = {
        x0: w.bbox.x0 - 2,
        x1: Math.min(w.bbox.x1 + 0.3 * fila, (l.words[i + 1]?.bbox.x0 ?? Infinity) - 1),
      };
      const zona = buscarAlzado(hoja, alzado.bbox, limites, base, fila);
      if (zona) candidatas.push({ w, zona, fila, base: base(zona.x0) });
    });
  }
  if (!candidatas.length) return salida;
  const hayAntes = (c: (typeof candidatas)[number]) => c.zona.x0 - c.w.bbox.x0 > 0.2 * c.fila;
  const corte = document.createElement('canvas');
  const ampliar = (c: Caja, veces: number) => {
    const borde = 30;
    corte.width = (c.x1 - c.x0) * veces + 2 * borde;
    corte.height = (c.bottom - c.top) * veces + 2 * borde;
    const ctx = corte.getContext('2d')!;
    // el borde del tono del papel: uno blanco se lee como una raya
    ctx.fillStyle = `rgb(${hoja.papel} ${hoja.papel} ${hoja.papel})`;
    ctx.fillRect(0, 0, corte.width, corte.height);
    const [w, h] = [c.x1 - c.x0, c.bottom - c.top];
    ctx.drawImage(lienzo, c.x0, c.top, w, h, borde, borde, w * veces, h * veces);
    return corte;
  };
  const leer = async (c: Caja, veces: number) =>
    (await lector.recognize(ampliar(c, veces), {}, { text: true })).data;
  await lector.setParameters({
    tessedit_pageseg_mode: '7' as never,
    tessedit_char_whitelist: '0123456789[]',
  });
  const leidas: { c: (typeof candidatas)[number]; marca: string }[] = [];
  for (const c of candidatas) {
    const { zona: z } = c;
    const { text, confidence } = await leer(
      { x0: z.x0 - 1, x1: z.x1 + 1, top: z.top - 2, bottom: z.bottom + 3 },
      2,
    );
    const m = /^(\[?)(\d{1,3})(\]?)$/.exec(text.replace(/\s/g, ''));
    // un "1" solo es casi una raya: se lee con poca seguridad
    const uno = z.x1 - z.x0 < 0.55 * (z.bottom - z.top) && (m?.[2] === '1' || !hayAntes(c));
    if (uno) leidas.push({ c, marca: '1' });
    else if (m && confidence > 50) leidas.push({ c, marca: m[1] || m[3] ? `[${m[2]}]` : m[2] });
  }
  await lector.setParameters({ tessedit_pageseg_mode: '8' as never, tessedit_char_whitelist: '' });
  for (const { c, marca } of leidas) {
    const { w, zona, fila, base } = c;
    let antes = '';
    if (hayAntes(c)) {
      const caja = {
        x0: w.bbox.x0 - 3,
        x1: zona.x0 - 1,
        top: Math.min(w.bbox.y0, base - fila) - 2,
        bottom: Math.max(w.bbox.y1, base + 0.25 * fila) + 2,
      };
      const { text, confidence } = await leer(caja, 1);
      const previo = w.symbols
        .filter((s) => (s.bbox.x0 + s.bbox.x1) / 2 < zona.x0)
        .map((s) => s.text)
        .join('');
      antes = confidence > 80 || !previo ? text.replace(/\s/g, '') : previo;
      // "1º" y "km2" no llevan notas
      if (!antes || /\d$/.test(antes)) continue;
    }
    const resto = w.symbols.filter((s) => (s.bbox.x0 + s.bbox.x1) / 2 > zona.x1);
    const despues = /^[.,;:!?»”)…]*/.exec(resto.map((s) => s.text).join(''))![0];
    salida.set(w, { antes, marca, despues });
  }
  await lector.setParameters({ tessedit_pageseg_mode: '3' as never });
  return salida;
}

/** Las fotos de la hoja, sin contar lo que se leyó como texto. */
async function recortarFotos(
  lienzo: HTMLCanvasElement,
  hoja: Hoja,
  bloques: Block[],
  escala: number,
): Promise<PaginaReconocida['fotos']> {
  const texto = bloques
    .flatMap((b) => b.paragraphs)
    .flatMap((p) => p.lines)
    .filter((l) => l.confidence > 70)
    .map(({ bbox: b }) => ({ x0: b.x0, x1: b.x1, top: b.y0, bottom: b.y1 }));
  const salida: PaginaReconocida['fotos'] = [];
  for (const c of buscarFotos(hoja, texto)) {
    const [w, h] = [c.x1 - c.x0, c.bottom - c.top];
    const achicar = Math.min(1, 1400 / Math.max(w, h));
    const corte = document.createElement('canvas');
    corte.width = w * achicar;
    corte.height = h * achicar;
    corte.getContext('2d')!.drawImage(lienzo, c.x0, c.top, w, h, 0, 0, corte.width, corte.height);
    const jpg = await new Promise<Blob | null>((ok) => corte.toBlob(ok, 'image/jpeg', 0.88));
    if (!jpg) continue;
    const caja = {
      x0: c.x0 / escala,
      x1: c.x1 / escala,
      top: c.top / escala,
      bottom: c.bottom / escala,
    };
    salida.push({ caja, datos: new Uint8Array(await jpg.arrayBuffer()) });
  }
  return salida;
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
    await lector.setParameters({ user_defined_dpi: '300' });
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
      const ctx = lienzo.getContext('2d')!;
      const leer = async () =>
        (await lector.recognize(lienzo, {}, { blocks: true, text: false })).data.blocks ?? [];
      const sacar = () => enGrises(ctx.getImageData(0, 0, lienzo.width, lienzo.height));
      let bloques = await leer();
      let hoja = sacar();
      const lineas = bloques.flatMap((b) => b.paragraphs).flatMap((p) => p.lines);
      if (lineas.filter((l) => l.confidence < 70).length >= 3) {
        const guias = buscarGuias(hoja, mediana(lineas.map((l) => l.rowAttributes.rowHeight)));
        ctx.fillStyle = '#fff';
        for (const g of guias) ctx.fillRect(g.x0, g.top, g.x1 - g.x0, g.bottom - g.top);
        if (guias.length >= 3) [bloques, hoja] = [await leer(), sacar()];
      }
      const llamadas = await leerLlamadas(lector, lienzo, hoja, bloques);
      const fotos = await recortarFotos(lienzo, hoja, bloques, escala);
      const enFoto = (p: Palabra) =>
        fotos.some(({ caja: c }) => {
          const [x, y] = [(p.x0 + p.x1) / 2, (p.top + p.bottom) / 2];
          return x > c.x0 && x < c.x1 && y > c.top && y < c.bottom;
        });
      salida.set(n, {
        // lo escrito dentro de un dibujo ya se ve en el dibujo
        palabras: palabrasDe(bloques, escala, ancho, alto, llamadas).filter((p) => !enFoto(p)),
        fotos,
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
