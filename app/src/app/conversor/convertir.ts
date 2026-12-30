import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { abrirPdf, leerIndicePdf } from '../datos/formatos';
import { VINETA, armarBloques, quitarEncabezados } from './bloques';
import { bajarFalsosTitulos, corregirSignos } from './correcciones';
import { DatosLibro, escribirEpub } from './epub';
import { Formula, buscarFormulas, buscarGraficos, recortarFormulas } from './formulas';
import { buscarIndice } from './indice';
import { leerPagina } from './leer-pagina';
import { PedidoOcr, alinear, emparejar, reconocer } from './reconocer';
import { armarPalabras, buscarTablas, moda, ordenarPagina } from './renglones';
import { Bloque, Caja, Informe, Linea, textoDe } from './tipos';

/** El PDF son fotos de páginas: hace falta reconocer el texto antes de convertir. */
export class NecesitaOcr extends Error {
  constructor(readonly paginas: number) {
    super('El PDF no tiene texto');
  }
}

const deFormula = (
  pagina: number,
  { caja, texto, datos }: Formula & { datos: Uint8Array },
  cuerpo: number,
): { top: number; bloque: Bloque } => ({
  top: caja.top,
  bloque: {
    tipo: 'img',
    pagina,
    tramos: [],
    nivel: 0,
    tam: 0,
    imagen: datos,
    formula: { ancho: (caja.x1 - caja.x0) / cuerpo, texto },
  },
});
const area = (c: Caja) => (c.x1 - c.x0) * (c.bottom - c.top);

export async function convertirPdf(
  datos: ArrayBuffer,
  libro: DatosLibro,
  progreso: (parte: number) => void,
  ocr?: PedidoOcr,
): Promise<{ epub: Blob; informe: Informe }> {
  const { pdfjs, tarea, doc } = await abrirPdf(datos, { fontExtraProperties: true });
  try {
    let cuerpo = await medirCuerpo(doc, pdfjs.OPS);
    const informe: Informe = {
      tipo: 'texto',
      paginas: doc.numPages,
      paginasColumnas: 0,
      paginasImagen: 0,
      palabras: 0,
      capitulos: 0,
      imagenes: 0,
      tablas: 0,
      formulas: 0,
      notas: 0,
      encabezados: 0,
      cortados: 0,
      rotos: 0,
      veredicto: 'bueno',
      avisos: [],
    };
    const paginas: Linea[][] = [];
    const altos: number[] = [];
    const extras: { top: number; bloque: Bloque }[][] = [];
    const sinLeer: number[] = [];
    let [total, rotos, conOcr] = [0, 0, 0];

    for (let n = 0; n < doc.numPages; n++) {
      ocr?.corte.throwIfAborted();
      const pagina = await doc.getPage(n + 1);
      const p = await leerPagina(pagina, pdfjs.OPS);
      const letras = p.caracteres.filter((c) => c.texto.trim());
      total += letras.length;
      rotos += letras.filter((c) => /^[\ufffd\ue000-\uf8ff\x00-\x1f]/.test(c.texto)).length;
      const imagenes = p.imagenes.filter((i) => i.x1 - i.x0 > 40 && i.bottom - i.top > 40);
      const grande = (i: Caja) => area(i) > 0.7 * p.ancho * p.alto;
      const hayGrande = imagenes.some(grande);
      const soloImagen = letras.length < 60 && hayGrande;
      if (soloImagen && ocr) {
        sinLeer.push(n);
        altos.push(p.alto);
        paginas.push([]);
        extras.push([]);
        pagina.cleanup();
        continue;
      }
      if (soloImagen && n) informe.paginasImagen++;
      if (hayGrande && !soloImagen) conOcr++;

      let palabras = armarPalabras(p.caracteres);
      const tablas = buscarTablas(p, palabras);
      for (const t of tablas) {
        palabras = palabras.filter((w) => {
          const [x, y] = [(w.x0 + w.x1) / 2, (w.top + w.bottom) / 2];
          return !(x >= t.x0 && x <= t.x1 && y >= t.top && y <= t.bottom);
        });
      }
      const enTabla = (c: Caja) =>
        tablas.some((t) => c.x0 < t.x1 && c.x1 > t.x0 && c.top < t.bottom && c.bottom > t.top);
      const graficos = buscarGraficos(p, palabras, cuerpo).filter((g) => !enTabla(g));
      for (const g of graficos)
        palabras = palabras.filter((w) => {
          const [x, y] = [(w.x0 + w.x1) / 2, (w.top + w.bottom) / 2];
          return !(x >= g.x0 && x <= g.x1 && y >= g.top && y <= g.bottom);
        });
      const formulas = await recortarFormulas(pagina, buscarFormulas(palabras, p.ancho, cuerpo));
      const usadas = new Set(formulas.flatMap((f) => f.palabras!));
      palabras = palabras.filter((w) => !usadas.has(w));
      const { lineas, columnas } = ordenarPagina(palabras, n, p.ancho, cuerpo);
      informe.paginasColumnas += +columnas;
      altos.push(p.alto);
      paginas.push(lineas);

      const vacio = { pagina: n, tramos: [], nivel: 0, tam: 0 };
      extras.push(
        tablas.map((t) => ({ top: t.top, bloque: { ...vacio, tipo: 'tabla', filas: t.filas } })),
      );
      // una lámina suelta se conserva; un libro escaneado se descarta más abajo
      const utiles = imagenes.filter(
        (i) => (soloImagen && n && informe.paginasImagen <= 20) || !grande(i),
      );
      for (const { caja, datos: imagen } of await recortar(pagina, [...utiles, ...graficos])) {
        extras[n].push({ top: caja.top, bloque: { ...vacio, tipo: 'img', imagen } });
      }
      for (const f of formulas) extras[n].push(deFormula(n, f, cuerpo));
      pagina.cleanup();
      if (!ocr) progreso((n + 1) / doc.numPages);
      // deja respirar a la pantalla entre páginas
      await new Promise((sigue) => setTimeout(sigue));
    }

    if (ocr && sinLeer.length) {
      const leidas = await reconocer(doc, sinLeer, ocr, progreso);
      const medida = emparejar([...leidas.values()].map((p) => p.palabras));
      if (sinLeer.length > 0.5 * doc.numPages) {
        cuerpo = medida || cuerpo;
        conOcr = doc.numPages;
      }
      for (const [n, p] of leidas) {
        altos[n] = p.alto;
        const letras = p.palabras.reduce((k, w) => k + w.texto.length, 0);
        // con tan poco texto es una lámina, una hoja en blanco o la tapa
        if (letras < 60 && (p.tinta > 0.03 || !n)) {
          if (!n) continue;
          const pagina = await doc.getPage(n + 1);
          const { width, height } = pagina.getViewport({ scale: 1 });
          const hoja = { x0: 0, x1: width, top: 0, bottom: height };
          for (const { datos: imagen } of await recortar(pagina, [hoja])) {
            const bloque: Bloque = {
              tipo: 'img',
              pagina: n,
              tramos: [],
              nivel: 0,
              tam: 0,
              imagen,
            };
            extras[n].push({ top: 0, bloque });
            informe.paginasImagen++;
          }
          continue;
        }
        for (const f of p.formulas) extras[n].push(deFormula(n, f, cuerpo));
        for (const { caja, datos: imagen } of n ? p.fotos : []) {
          const bloque: Bloque = { tipo: 'img', pagina: n, tramos: [], nivel: 0, tam: 0, imagen };
          extras[n].push({ top: caja.top, bloque });
        }
        const { lineas, columnas } = ordenarPagina(p.palabras, n, p.ancho, cuerpo);
        informe.paginasColumnas += +columnas;
        paginas[n] = lineas;
        total += letras;
      }
      const leidasEnOrden = sinLeer.map((n) => paginas[n]);
      alinear(leidasEnOrden);
      bajarFalsosTitulos(leidasEnOrden, cuerpo);
    } else if (
      informe.paginasImagen > 0.5 * doc.numPages ||
      (total < 50 * doc.numPages && informe.paginasImagen)
    ) {
      throw new NecesitaOcr(doc.numPages);
    }
    if (conOcr > 0.5 * doc.numPages) informe.tipo = 'ocr';
    informe.rotos = total ? (100 * rotos) / total : 0;
    informe.encabezados = quitarEncabezados(paginas, altos, cuerpo);
    const marcadores = (await leerIndicePdf(doc).catch(() => [])).map((e) => ({
      nivel: e.nivel,
      titulo: e.titulo,
      pagina: Number(e.destino) - 1,
    }));
    // sin marcadores, sirve la página del índice; el EPUB arma el suyo, con enlaces
    const impreso = marcadores.length < 2 ? buscarIndice(paginas) : null;
    for (const n of impreso?.hojas ?? []) paginas[n] = [];
    const bloques = armarBloques(paginas, extras, cuerpo, impreso?.marcadores ?? marcadores);
    if (ocr?.idioma === 'spa' && informe.tipo === 'ocr') corregirSignos(bloques);
    informe.formulas = bloques.filter((b) => b.formula).length;
    informe.imagenes = bloques.filter((b) => b.tipo === 'img').length - informe.formulas;
    informe.tablas = bloques.filter((b) => b.tipo === 'tabla').length;
    informe.palabras = bloques.reduce((n, b) => n + (textoDe(b).match(/\S+/g)?.length ?? 0), 0);
    if (!informe.palabras) throw new Error('No se encontró texto');

    const { default: Zip } = await import('jszip');
    const epub = await escribirEpub(Zip, bloques, await enJpg(libro), cuerpo, informe);
    evaluar(bloques, informe);
    return { epub, informe };
  } finally {
    await tarea.destroy();
  }
}

/** Tamaño de letra más usado, con una muestra repartida por todo el libro. */
async function medirCuerpo(doc: PDFDocumentProxy, OPS: Record<string, number>): Promise<number> {
  const paso = Math.max(1, Math.floor(doc.numPages / 25));
  const tams: number[] = [];
  for (let n = 1; n <= doc.numPages; n += paso) {
    const p = await leerPagina(await doc.getPage(n), OPS);
    for (const c of p.caracteres) tams.push(c.tam);
  }
  return moda(tams, 0.5) || 10;
}

/** Dibuja la página y recorta de ahí: así salen bien las imágenes con máscaras o recortes. */
async function recortar(pagina: PDFPageProxy, cajas: Caja[]) {
  if (!cajas.length) return [];
  const viewport = pagina.getViewport({ scale: 150 / 72 });
  const lienzo = document.createElement('canvas');
  lienzo.width = viewport.width;
  lienzo.height = viewport.height;
  await pagina.render({ canvas: lienzo, viewport, intent: 'print' }).promise;
  const salida: { caja: Caja; datos: Uint8Array }[] = [];
  for (const caja of cajas) {
    const e = viewport.scale;
    const [x, y] = [Math.max(0, caja.x0 * e), Math.max(0, caja.top * e)];
    const w = Math.min(lienzo.width, caja.x1 * e) - x;
    const h = Math.min(lienzo.height, caja.bottom * e) - y;
    if (w < 20 || h < 20) continue;
    const corte = document.createElement('canvas');
    corte.width = w;
    corte.height = h;
    corte.getContext('2d')!.drawImage(lienzo, x, y, w, h, 0, 0, w, h);
    salida.push({ caja, datos: new Uint8Array(await (await aJpg(corte)).arrayBuffer()) });
  }
  return salida;
}

const aJpg = (c: HTMLCanvasElement) =>
  new Promise<Blob>((ok, falla) =>
    c.toBlob(
      (b) => (b ? ok(b) : falla(new Error('No se pudo guardar una imagen'))),
      'image/jpeg',
      0.88,
    ),
  );

/** Las tapas pueden venir en PNG o WebP, y el EPUB las declara como JPG. */
async function enJpg(libro: DatosLibro): Promise<DatosLibro> {
  const pasar = async (b?: Blob) => {
    if (!b || b.type === 'image/jpeg') return b;
    const imagen = await createImageBitmap(b);
    const c = document.createElement('canvas');
    c.width = imagen.width;
    c.height = imagen.height;
    c.getContext('2d')!.drawImage(imagen, 0, 0);
    return aJpg(c);
  };
  return { ...libro, tapa: await pasar(libro.tapa), contratapa: await pasar(libro.contratapa) };
}

export function evaluar(bloques: Bloque[], i: Informe): void {
  const parrafos = bloques
    .filter((b) => b.tipo === 'p' && !b.sigue)
    .map((b) => textoDe(b).trim())
    .filter((t) => t.length > 30 && !VINETA.test(t));
  // un párrafo que arranca en minúscula casi siempre es un corte mal hecho
  const malos = parrafos.filter((t) => /^\p{Ll}/u.test(t)).length;
  i.cortados = parrafos.length ? (100 * malos) / parrafos.length : 0;
  const sinCapitulos = i.capitulos < 2 && i.paginas > 20;
  const pct = (n: number) => `${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;
  const cuantas = (n: number, una: string, varias: string) =>
    n === 1 ? `1 ${una}` : `${n} ${varias}`;
  if (i.rotos > 1) i.avisos.push(`El ${pct(i.rotos)} de las letras no se puede leer.`);
  if (i.cortados > 5)
    i.avisos.push(`El ${pct(i.cortados)} de los párrafos parece cortado al medio.`);
  if (sinCapitulos) i.avisos.push('No se detectaron capítulos.');
  if (i.paginasColumnas)
    i.avisos.push(
      `${cuantas(i.paginasColumnas, 'página', 'páginas')} a dos columnas: revisá el orden.`,
    );
  if (i.tablas) i.avisos.push(`${cuantas(i.tablas, 'tabla', 'tablas')}: revisá las celdas.`);
  if (i.formulas)
    i.avisos.push(`${cuantas(i.formulas, 'fórmula quedó', 'fórmulas quedaron')} como imagen.`);
  if (i.paginasImagen)
    i.avisos.push(`${cuantas(i.paginasImagen, 'página quedó', 'páginas quedaron')} como imagen.`);
  if (i.tipo === 'ocr')
    i.avisos.push('El texto viene de un escaneo: puede traer errores de lectura.');
  if (i.rotos > 5 || i.cortados > 15) i.veredicto = 'malo';
  else if (
    i.rotos > 1 ||
    i.cortados > 5 ||
    i.tipo !== 'texto' ||
    i.paginasImagen > 0.05 * i.paginas ||
    sinCapitulos
  ) {
    i.veredicto = 'revisar';
  }
}
