import { Caja } from '../conversor/tipos';

/**
 * Muchos PDF traen la tapa pegada en una hoja blanca. Devuelve dónde está la imagen, o null si la
 * página ya es la tapa, o si es una portadilla de texto, que se deja como está.
 */
export function buscarTapa(px: Uint8ClampedArray, ancho: number, alto: number): Caja | null {
  const en = (x: number, y: number) => {
    const i = 4 * (y * ancho + x);
    return [px[i], px[i + 1], px[i + 2]];
  };
  const lejos = (a: number[], b: number[], tope: number) =>
    a.some((v, i) => Math.abs(v - b[i]) > tope);
  const fondo = en(0, 0);
  const esquinas = [en(ancho - 1, 0), en(0, alto - 1), en(ancho - 1, alto - 1)];
  if (esquinas.some((e) => lejos(e, fondo, 14))) return null;

  const filas = new Array<number>(alto).fill(0);
  const columnas = new Array<number>(ancho).fill(0);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      if (!lejos(en(x, y), fondo, 24)) continue;
      filas[y]++;
      columnas[x]++;
    }
  }
  // unos píxeles sueltos son ruido del escaneo, no parte de la tapa
  const borde = (v: number[], minimo: number) => {
    const desde = v.findIndex((n) => n > minimo);
    return desde < 0 ? null : [desde, v.length - [...v].reverse().findIndex((n) => n > minimo)];
  };
  const [v, h] = [borde(filas, ancho * 0.02), borde(columnas, alto * 0.02)];
  if (!v || !h) return null;
  const caja = { x0: h[0], x1: h[1], top: v[0], bottom: v[1] };
  const [w, a] = [caja.x1 - caja.x0, caja.bottom - caja.top];
  let llenos = 0;
  for (let y = caja.top; y < caja.bottom; y++) {
    for (let x = caja.x0; x < caja.x1; x++) if (lejos(en(x, y), fondo, 24)) llenos++;
  }
  const esImagen = llenos > 0.55 * w * a && w * a > 0.08 * ancho * alto;
  const pareceTapa = w / a > 0.45 && w / a < 1.15;
  const hayMargen = w < 0.985 * ancho || a < 0.985 * alto;
  return esImagen && pareceTapa && hayMargen ? caja : null;
}

/** Título legible a partir del nombre del archivo: "Autor-Nombre_del-libro.pdf". */
export function tituloDeArchivo(nombre: string): string {
  const base = nombre.replace(/\.(pdf|epub)$/i, '');
  const conEspacios = /\s/.test(base.trim())
    ? base.replace(/_+/g, ' ')
    : base.replace(/[-_+]+/g, ' ');
  return conEspacios.replace(/\s+/g, ' ').trim() || nombre;
}

/** Algunos programas completan el título del PDF con su nombre o el del archivo original. */
export function tituloUtil(titulo: string): string {
  const t = titulo.trim();
  return /^(microsoft (word|powerpoint)|untitled|sin t[ií]tulo|documento?\s*\d*$)|\.(docx?|pdf|indd|qxd|rtf)$/i.test(
    t,
  )
    ? ''
    : t;
}
