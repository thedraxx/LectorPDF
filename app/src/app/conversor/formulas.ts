import type { PDFPageProxy } from 'pdfjs-dist';
import { buscarCanal } from './renglones';
import { Caja, PaginaLeida, Palabra } from './tipos';

/** Fuentes que solo se usan para escribir matemática. */
export const FUENTE_MATE =
  /math|cmmi|cmsy|cmex|msam|msbm|eufm|euclid|^(\w+\+)?symbol|mtextra|mt-extra/;
export const SIGNO_MATE = /[=<>±×÷∑∏∫∮√∞≈≠≤≥≡∂∇∈∉⊂⊆∪∩∀∃→⇒⇔∆Δ∝⊥∥]/;
const FUNCION =
  /^(sin|sen|cos|tan|tg|cot|sec|csc|log|ln|exp|l[ií]m|m[aá]x|m[ií]n|sup|inf|det|dim|ker|arg|mcd|mcm|gcd|mod|rot|div|grad|arc\w+|\w+h)$/;
/** Una palabra de verdad: lo que distingue a un renglón de texto de una fórmula. */
export const esPalabra = (t: string) => {
  const letras = /^\P{L}*(\p{L}{3,})\P{L}*$/u.exec(t)?.[1];
  return !!letras && !FUNCION.test(letras.toLowerCase());
};

export interface Formula {
  caja: Caja;
  /** Lo que dice, para quien la escucha o la busca. */
  texto: string;
  palabras?: Palabra[];
}

interface Renglon {
  ws: Palabra[];
  bottom: number;
  tipo: 'texto' | 'formula' | 'nada';
}

const bordes = (ws: Palabra[]): Caja => ({
  x0: Math.min(...ws.map((w) => w.x0)),
  x1: Math.max(...ws.map((w) => w.x1)),
  top: Math.min(...ws.map((w) => w.top)),
  bottom: Math.max(...ws.map((w) => w.bottom)),
});

/**
 * Las fórmulas que ocupan su propio renglón. Un EPUB no puede escribir una fracción o una matriz
 * con texto común, así que se guardan como imagen.
 */
export function buscarFormulas(palabras: Palabra[], ancho: number, cuerpo: number): Formula[] {
  if (!palabras.some((w) => w.mate)) return [];
  const canal = buscarCanal(palabras, ancho);
  if (canal !== null)
    return [
      ...enColumna(
        palabras.filter((w) => w.x1 <= canal),
        cuerpo,
      ),
      ...enColumna(
        palabras.filter((w) => w.x0 >= canal),
        cuerpo,
      ),
    ];
  return enColumna(palabras, cuerpo);
}

/** Lo que es texto común con algún símbolo se deja como texto: "2) S¹" o "zu R.". */
function empiezaComoTexto(ws: Palabra[]): boolean {
  const enOrden = [...ws].sort((a, b) => a.x0 - b.x0);
  const [primera] = enOrden;
  if (/^([•·▪‣]|\(?\w{1,2}\))/.test(enOrden.map((w) => w.texto).join(''))) return true;
  return (
    !primera.mate && /^\p{L}{2,}/u.test(primera.texto) && !FUNCION.test(primera.texto.toLowerCase())
  );
}

function esFormula(ws: Palabra[], cuerpo: number): boolean {
  const c = bordes(ws);
  const dice = ws.map((w) => w.texto).join('');
  return c.bottom - c.top > 1.9 * cuerpo || (dice.length > 2 && SIGNO_MATE.test(dice));
}

function enRenglones(palabras: Palabra[], cuerpo: number): Renglon[] {
  const renglones: Renglon[] = [];
  for (const w of [...palabras].sort((a, b) => a.bottom - b.bottom)) {
    const r = renglones.at(-1);
    if (r && w.bottom - r.bottom < 0.45 * cuerpo) r.ws.push(w);
    else renglones.push({ ws: [w], bottom: w.bottom, tipo: 'nada' });
  }
  return renglones;
}

/**
 * Gráficos dibujados con líneas, que no figuran como imagen en el PDF. Devuelve cada zona con sus
 * rótulos adentro.
 */
export function buscarGraficos(p: PaginaLeida, palabras: Palabra[], cuerpo: number): Caja[] {
  const cerca = 12;
  const enorme = (c: Caja) => c.x1 - c.x0 > 0.9 * p.ancho && c.bottom - c.top > 0.9 * p.alto;
  if (p.dibujos.filter((d) => d.libre).length < 2 || p.dibujos.length > 20000) return [];
  let grupos: (Caja & { libres: number })[] = [];
  for (const d of p.dibujos) {
    if (enorme(d)) continue;
    let nuevo = { x0: d.x0, x1: d.x1, top: d.top, bottom: d.bottom, libres: +d.libre };
    const resto: typeof grupos = [];
    for (const g of grupos) {
      const toca =
        nuevo.x0 < g.x1 + cerca &&
        nuevo.x1 > g.x0 - cerca &&
        nuevo.top < g.bottom + cerca &&
        nuevo.bottom > g.top - cerca;
      if (!toca) resto.push(g);
      else
        nuevo = {
          x0: Math.min(nuevo.x0, g.x0),
          x1: Math.max(nuevo.x1, g.x1),
          top: Math.min(nuevo.top, g.top),
          bottom: Math.max(nuevo.bottom, g.bottom),
          libres: nuevo.libres + g.libres,
        };
    }
    grupos = [...resto, nuevo];
  }
  const prosa = enRenglones(palabras, cuerpo)
    .filter((r) => r.ws.filter((w) => esPalabra(w.texto)).length > 4)
    .flatMap((r) => r.ws);
  const enProsa = new Set(prosa);
  return grupos.flatMap(({ libres, ...g }) => {
    if (libres < 2 || g.x1 - g.x0 < 45 || g.bottom - g.top < 30) return [];
    const toca = (w: Palabra, margen: number) =>
      w.x0 < g.x1 + margen &&
      w.x1 > g.x0 - margen &&
      w.top < g.bottom + margen &&
      w.bottom > g.top - margen;
    // un recuadro con texto adentro no es un gráfico
    if (prosa.filter((w) => toca(w, -3)).length > 6) return [];
    const rotulos = palabras.filter((w) => !enProsa.has(w) && toca(w, 0.6 * cuerpo));
    const c = bordes([...rotulos, g as Palabra]);
    return [{ x0: c.x0 - 3, x1: c.x1 + 3, top: c.top - 2, bottom: c.bottom + 2 }];
  });
}

function enColumna(palabras: Palabra[], cuerpo: number): Formula[] {
  const renglones = enRenglones(palabras, cuerpo);
  const largo = (ws: Palabra[]) => ws.reduce((n, w) => n + w.texto.length, 0);
  for (const r of renglones) {
    const prosa = largo(r.ws.filter((w) => !w.mate && esPalabra(w.texto)));
    if (prosa >= 0.35 * largo(r.ws) || prosa > 24) r.tipo = 'texto';
    else if (empiezaComoTexto(r.ws)) r.tipo = 'texto';
    else if (r.ws.some((w) => w.mate)) r.tipo = 'formula';
  }
  const texto = renglones.filter((r) => r.tipo === 'texto');
  if (!texto.length) return [];
  const margen = Math.min(...texto.map((r) => bordes(r.ws).x0));
  // un párrafo puede terminar en una palabra corta: "es"
  for (const r of renglones)
    if (r.tipo === 'nada' && bordes(r.ws).x0 < margen + cuerpo && /^\p{L}/u.test(r.ws[0].texto))
      r.tipo = 'texto';
  // un símbolo a otra altura dentro de una frase no es una fórmula aparte
  for (const r of renglones)
    if (r.tipo !== 'texto' && texto.some((t) => Math.abs(t.bottom - r.bottom) < 0.85 * cuerpo))
      r.tipo = 'texto';
  // el final de un párrafo puede ser "f(x) = 0.": va pegado al margen y al renglón de arriba
  renglones.forEach((r, i) => {
    if (r.tipo !== 'formula') return;
    const previo = renglones[i - 1];
    const suelto = !previo || r.bottom - previo.bottom > 1.7 * cuerpo;
    if (bordes(r.ws).x0 < margen + 1.5 * cuerpo && !suelto) r.tipo = 'texto';
  });
  // los índices de una suma o un denominador son renglones aparte, sin nada que los delate
  const salida: Formula[] = [];
  for (let i = 0; i < renglones.length; i++) {
    if (renglones[i].tipo === 'texto') continue;
    let j = i;
    while (
      renglones[j + 1] &&
      renglones[j + 1].tipo !== 'texto' &&
      renglones[j + 1].bottom - renglones[j].bottom < 2.6 * cuerpo
    )
      j++;
    const grupo = renglones.slice(i, j + 1);
    const todas = grupo.flatMap((r) => r.ws);
    if (grupo.some((r) => r.tipo === 'formula') && esFormula(todas, cuerpo)) {
      const [arriba, abajo] = [renglones[i - 1], renglones[j + 1]];
      const caja = bordes(todas);
      // los paréntesis altos cuelgan de su línea: el recorte ajusta después a la tinta
      caja.top = Math.max(
        caja.top - 1.5 * cuerpo,
        arriba ? Math.max(...arriba.ws.map((w) => w.bottom)) + 0.5 : 0,
      );
      const tope = abajo
        ? Math.min(...abajo.ws.filter((w) => !w.mate).map((w) => w.top))
        : Infinity;
      caja.bottom = Math.min(caja.bottom + 1.5 * cuerpo, tope);
      const dice = grupo.map((r) =>
        [...r.ws]
          .sort((a, b) => a.x0 - b.x0)
          .map((w) => w.texto)
          .join(' '),
      );
      salida.push({ caja, texto: dice.join(' '), palabras: todas });
    }
    i = j;
  }
  return salida;
}

/** Recorta cada fórmula bien grande y ajustada a su tinta. */
export async function recortarFormulas(
  pagina: PDFPageProxy,
  formulas: Formula[],
): Promise<(Formula & { datos: Uint8Array })[]> {
  if (!formulas.length) return [];
  const e = 3.5;
  const viewport = pagina.getViewport({ scale: e });
  const lienzo = document.createElement('canvas');
  lienzo.width = viewport.width;
  lienzo.height = viewport.height;
  await pagina.render({ canvas: lienzo, viewport, intent: 'print' }).promise;
  const ctx = lienzo.getContext('2d')!;
  const salida: (Formula & { datos: Uint8Array })[] = [];
  for (const f of formulas) {
    const x = Math.max(0, Math.floor((f.caja.x0 - 4) * e));
    const y = Math.max(0, Math.floor(f.caja.top * e));
    const w = Math.min(lienzo.width - x, Math.ceil((f.caja.x1 - f.caja.x0 + 8) * e));
    const h = Math.min(lienzo.height - y, Math.ceil((f.caja.bottom - f.caja.top) * e));
    if (w < 8 || h < 8) continue;
    const { data } = ctx.getImageData(x, y, w, h);
    let [x0, x1, y0, y1] = [w, -1, h, -1];
    for (let i = 0; i < w * h; i++) {
      if (data[i * 4 + 1] > 170) continue;
      const [cx, cy] = [i % w, Math.floor(i / w)];
      [x0, x1, y0, y1] = [Math.min(x0, cx), Math.max(x1, cx), Math.min(y0, cy), Math.max(y1, cy)];
    }
    if (x1 < 0) continue;
    const borde = 4;
    const corte = document.createElement('canvas');
    corte.width = x1 - x0 + 1 + 2 * borde;
    corte.height = y1 - y0 + 1 + 2 * borde;
    const c = corte.getContext('2d')!;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, corte.width, corte.height);
    const [an, al] = [x1 - x0 + 1, y1 - y0 + 1];
    c.drawImage(lienzo, x + x0, y + y0, an, al, borde, borde, an, al);
    const png = await new Promise<Blob | null>((ok) => corte.toBlob(ok, 'image/png'));
    if (!png) continue;
    const caja = {
      x0: (x + x0 - borde) / e,
      x1: (x + x1 + borde) / e,
      top: (y + y0) / e,
      bottom: (y + y1) / e,
    };
    salida.push({ ...f, caja, datos: new Uint8Array(await png.arrayBuffer()) });
  }
  return salida;
}
