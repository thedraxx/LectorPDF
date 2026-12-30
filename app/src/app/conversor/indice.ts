import { normal } from './bloques';
import { EntradaMarcador, Linea, textoDe } from './tipos';

interface Entrada {
  titulo: string;
  numero: number;
  x0: number;
}

const RENGLON =
  /^(.*?\p{L}.*?)[\s.·•…_,-]*\s[\s.·•…_-]*(\d{1,4})\s*$|^(.*?\p{L}.*?)[.·•…_]{2,}\s*(\d{1,4})\s*$/u;
const ROTULO =
  /^([ií]ndice( general)?|contenidos?|sumario|tabla de contenidos?|(table of )?contents)$/i;

/** Letras que hay que cambiar para pasar de una palabra a la otra, hasta `tope`. */
function distancia(a: string, b: string, tope: number): number {
  if (Math.abs(a.length - b.length) > tope) return tope + 1;
  let previa = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++)
      fila[j] = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + +(a[i - 1] !== b[j - 1]));
    if (Math.min(...fila) > tope) return tope + 1;
    previa = fila;
  }
  return previa[b.length];
}
const parecidos = (a: string, b: string) => {
  const tope = Math.floor(Math.max(a.length, b.length) * 0.15);
  return a === b || (tope > 0 && distancia(a, b, tope) <= tope);
};

function leerHoja(lineas: Linea[]): { entradas: Entrada[]; sueltas: number } {
  const entradas: Entrada[] = [];
  let [previo, sueltas]: [Linea | null, number] = [null, 0];
  for (const l of lineas) {
    const t = textoDe(l).trim();
    if (ROTULO.test(t)) continue;
    const m = RENGLON.exec(t);
    if (!m) {
      sueltas++;
      // un título largo ocupa dos renglones y el número va en el segundo
      previo = previo ? null : l;
      continue;
    }
    const titulo = (m[1] ?? m[3]).trim();
    entradas.push({
      titulo: previo ? `${textoDe(previo).trim()} ${titulo}` : titulo,
      numero: Number(m[2] ?? m[4]),
      x0: previo?.x0 ?? l.x0,
    });
    previo = null;
  }
  return { entradas, sueltas };
}

/**
 * Busca la página del índice y encuentra cada título en su lugar. Solo confía en ella si la mayoría
 * de los títulos aparece con el mismo desfase entre el número impreso y la hoja.
 */
export function buscarIndice(
  paginas: Linea[][],
): { marcadores: EntradaMarcador[]; hojas: number[] } | null {
  const total = paginas.length;
  const cerca = (n: number) =>
    n < Math.max(15, total * 0.15) || n >= total - Math.max(6, total * 0.05);
  const posibles = new Map<number, Entrada[]>();
  paginas.forEach((ls, n) => {
    if (!cerca(n) || ls.length < 3) return;
    const { entradas, sueltas } = leerHoja(ls);
    const suben = entradas.filter((e, i) => !i || e.numero >= entradas[i - 1].numero).length;
    const rotulo = ls.slice(0, 2).some((l) => ROTULO.test(textoDe(l).trim()));
    if (
      entradas.length >= (rotulo ? 2 : 4) &&
      suben >= 0.8 * entradas.length &&
      sueltas <= entradas.length
    )
      posibles.set(n, entradas);
  });
  // las hojas del índice van seguidas
  const tandas: number[][] = [];
  for (const n of posibles.keys()) {
    const t = tandas[tandas.length - 1];
    if (t && n - t[t.length - 1] === 1) t.push(n);
    else tandas.push([n]);
  }
  let mejor: { marcadores: EntradaMarcador[]; hojas: number[] } | null = null;
  for (const hojas of tandas) {
    const entradas = hojas.flatMap((n) => posibles.get(n)!);
    const lugares = entradas.map((e) => ubicar(e, paginas, hojas));
    const votos = new Map<number, number>();
    lugares.forEach((ls, i) => {
      for (const d of new Set(ls.map((l) => l.pagina - entradas[i].numero)))
        votos.set(d, (votos.get(d) ?? 0) + 1);
    });
    const [desfase, veces] = [...votos].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    if (veces < 3 || veces < 0.5 * entradas.length) continue;
    const margenes = [...new Set(entradas.map((e) => Math.round(e.x0 / 6)))].sort((a, b) => a - b);
    const niveles = margenes.filter((m, i) => !i || m - margenes[i - 1] > 1);
    const marcadores = entradas.flatMap((e, i): EntradaMarcador[] => {
      const lugar = lugares[i].find((l) => Math.abs(l.pagina - e.numero - desfase) <= 1);
      if (!lugar) return [];
      const x = Math.round(e.x0 / 6);
      return [{ ...lugar, nivel: niveles.filter((m) => m <= x).length }];
    });
    if (marcadores.length > (mejor?.marcadores.length ?? 0)) mejor = { marcadores, hojas };
  }
  return mejor;
}

/** Dónde aparece el título fuera del índice, con el texto tal como quedó en esa hoja. */
function ubicar(e: Entrada, paginas: Linea[][], hojas: number[]) {
  const buscado = normal(e.titulo);
  const salida: { pagina: number; titulo: string }[] = [];
  if (buscado.length < 2) return salida;
  paginas.forEach((ls, pagina) => {
    if (hojas.includes(pagina)) return;
    for (let i = 0; i < ls.length; i++) {
      let junto = '';
      // el título puede venir partido en renglones: "Capítulo 1" y abajo su nombre
      for (let k = i; k < Math.min(ls.length, i + 3); k++) {
        junto += (junto && ' ') + textoDe(ls[k]).trim();
        const n = normal(junto);
        if (n.length > buscado.length * 1.2) break;
        if (parecidos(n, buscado) || (n.length > 5 && buscado.endsWith(n))) {
          salida.push({ pagina, titulo: junto });
          return;
        }
      }
    }
  });
  return salida;
}
