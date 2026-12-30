import type { PDFPageProxy } from 'pdfjs-dist';
import { FUENTE_MATE, SIGNO_MATE } from './formulas';
import { Caja, Caracter, Dibujo, PaginaLeida } from './tipos';

type Matriz = [number, number, number, number, number, number];
type Glifo = { unicode: string; width: number; isSpace: boolean } | number | null;
interface Fuente {
  name?: string;
  bold?: boolean;
  italic?: boolean;
  descent?: number;
  fontMatrix?: number[];
}

const por = (m: Matriz, n: Matriz): Matriz => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const punto = (m: Matriz, x: number, y: number) => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

function caja(m: Matriz, x: number, y: number, w: number, h: number): Caja {
  const [a, b] = [punto(m, x, y), punto(m, x + w, y + h)];
  return {
    x0: Math.min(a[0], b[0]),
    x1: Math.max(a[0], b[0]),
    top: Math.min(a[1], b[1]),
    bottom: Math.max(a[1], b[1]),
  };
}

/**
 * Recorre las instrucciones de dibujo de la página. `getTextContent` alcanza para buscar o copiar,
 * pero junta letras de distinto tamaño y acá hace falta la posición exacta de cada una.
 */
export async function leerPagina(
  pagina: PDFPageProxy,
  OPS: Record<string, number>,
): Promise<PaginaLeida> {
  const vista = pagina.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await pagina.getOperatorList();
  const caracteres: Caracter[] = [];
  const imagenes: Caja[] = [];
  const trazos: Caja[] = [];
  const dibujos: Dibujo[] = [];

  let e = {
    ctm: vista.transform as Matriz,
    fuente: null as Fuente | null,
    tam: 0,
    letra: 0,
    palabra: 0,
    escala: 1,
    interlinea: 0,
    alza: 0,
  };
  const pila: (typeof e)[] = [];
  let tm: Matriz = [1, 0, 0, 1, 0, 0];
  let [x, y, lx, ly] = [0, 0, 0, 0];
  const mover = (dx: number, dy: number) => {
    x = lx += dx;
    y = ly += dy;
  };

  const mostrar = (glifos: Glifo[]) => {
    const f = e.fuente;
    if (!f) return;
    const nombre = (f.name ?? '').toLowerCase();
    const estilo = {
      negrita: !!f.bold || /bold|black|heavy/.test(nombre),
      cursiva: !!f.italic || /italic|oblique|cursiva/.test(nombre),
    };
    const mate = FUENTE_MATE.test(nombre);
    const m = por(e.ctm, tm);
    // el texto girado o al margen no forma parte de la lectura
    const derecho = m[0] > 0 && m[3] < 0 === e.tam > 0 && Math.abs(m[1]) < 0.01 * Math.abs(m[0]);
    const anchoLetra = e.tam * (f.fontMatrix?.[0] ?? 0.001);
    for (const g of glifos) {
      if (typeof g === 'number') {
        x -= (g / 1000) * e.tam * e.escala;
        continue;
      }
      if (!g) continue;
      const w = g.width * anchoLetra * e.escala;
      if (derecho && g.unicode) {
        const [x0, base] = punto(m, x, y + e.alza);
        const tam = Math.abs(m[3] * e.tam);
        // las fuentes de matemática declaran alturas raras, que separan un "∈" de su renglón
        const bottom = base - (mate ? -0.22 : f.descent || -0.22) * tam;
        caracteres.push({
          texto: g.unicode,
          x0,
          x1: x0 + w * m[0],
          top: bottom - tam,
          bottom,
          tam,
          ...estilo,
          mate: mate || SIGNO_MATE.test(g.unicode),
        });
      }
      x += w + (e.letra + (g.isSpace ? e.palabra : 0)) * e.escala;
    }
  };

  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i] as never[];
    switch (fnArray[i]) {
      case OPS['save']:
        pila.push({ ...e });
        break;
      case OPS['restore']:
      case OPS['paintFormXObjectEnd']:
        e = pila.pop() ?? e;
        break;
      case OPS['transform']:
        e.ctm = por(e.ctm, a as unknown as Matriz);
        break;
      case OPS['paintFormXObjectBegin']:
        pila.push({ ...e });
        if (a[0]) e.ctm = por(e.ctm, a[0] as unknown as Matriz);
        break;
      case OPS['beginText']:
        tm = [1, 0, 0, 1, 0, 0];
        x = y = lx = ly = 0;
        break;
      case OPS['setTextMatrix']:
        tm = Array.from(a[0] as unknown as Matriz) as Matriz;
        x = y = lx = ly = 0;
        break;
      case OPS['moveText']:
        mover(a[0], a[1]);
        break;
      case OPS['setLeadingMoveText']:
        e.interlinea = -a[1];
        mover(a[0], a[1]);
        break;
      case OPS['nextLine']:
        mover(0, -e.interlinea);
        break;
      case OPS['setLeading']:
        e.interlinea = a[0];
        break;
      case OPS['setCharSpacing']:
        e.letra = a[0];
        break;
      case OPS['setWordSpacing']:
        e.palabra = a[0];
        break;
      case OPS['setHScale']:
        e.escala = a[0] / 100;
        break;
      case OPS['setTextRise']:
        e.alza = a[0];
        break;
      case OPS['setFont']:
        e.fuente = pagina.commonObjs.has(a[0]) ? (pagina.commonObjs.get(a[0]) as Fuente) : null;
        e.tam = a[1];
        break;
      case OPS['showText']:
        mostrar(a[0] as unknown as Glifo[]);
        break;
      case OPS['paintImageXObject']:
      case OPS['paintInlineImageXObject']:
        imagenes.push(caja(e.ctm, 0, 0, 1, 1));
        break;
      case OPS['constructPath']:
        trazos.push(...rectas(a[1]?.[0] as ArrayLike<number> | null, e.ctm));
        // los que terminan así solo recortan: no se ven
        if ((a[0] as number) !== OPS['endPath']) {
          const d = medir(a[1]?.[0] as ArrayLike<number> | null, e.ctm);
          if (d) dibujos.push(d);
        }
        break;
    }
  }
  return { ancho: vista.width, alto: vista.height, caracteres, imagenes, trazos, dibujos };
}

function medir(d: ArrayLike<number> | null, m: Matriz): Dibujo | null {
  if (!d) return null;
  const c = { x0: Infinity, x1: -Infinity, top: Infinity, bottom: -Infinity, libre: false };
  let previo = [0, 0];
  const pasar = (x: number, y: number, linea: boolean) => {
    const p = punto(m, x, y);
    c.x0 = Math.min(c.x0, p[0]);
    c.x1 = Math.max(c.x1, p[0]);
    c.top = Math.min(c.top, p[1]);
    c.bottom = Math.max(c.bottom, p[1]);
    if (linea && Math.abs(p[0] - previo[0]) > 2 && Math.abs(p[1] - previo[1]) > 2) c.libre = true;
    previo = p;
  };
  for (let i = 0; i < d.length;) {
    const op = d[i++];
    if (op === 0 || op === 1) pasar(d[i++], d[i++], op === 1);
    else if (op === 2 || op === 3) {
      c.libre = true;
      for (let k = op === 2 ? 3 : 2; k; k--) pasar(d[i++], d[i++], false);
    } else if (op !== 4) break;
  }
  return c.x1 >= c.x0 ? c : null;
}

/** Segmentos horizontales y verticales de un trazo. Los valores son: instrucción y coordenadas. */
function rectas(d: ArrayLike<number> | null, m: Matriz): Caja[] {
  const salida: Caja[] = [];
  if (!d) return salida;
  let [px, py, ix, iy] = [0, 0, 0, 0];
  const linea = (nx: number, ny: number) => {
    const c = caja(m, px, py, nx - px, ny - py);
    if (
      Math.min(c.x1 - c.x0, c.bottom - c.top) < 1.5 &&
      Math.max(c.x1 - c.x0, c.bottom - c.top) > 5
    )
      salida.push(c);
    [px, py] = [nx, ny];
  };
  for (let i = 0; i < d.length;) {
    switch (d[i++]) {
      case 0:
        [px, py] = [ix, iy] = [d[i++], d[i++]];
        break;
      case 1:
        linea(d[i++], d[i++]);
        break;
      case 2:
        i += 4;
        [px, py] = [d[i++], d[i++]];
        break;
      case 3:
        i += 2;
        [px, py] = [d[i++], d[i++]];
        break;
      case 4:
        linea(ix, iy);
        break;
      default:
        return salida;
    }
  }
  return salida;
}
