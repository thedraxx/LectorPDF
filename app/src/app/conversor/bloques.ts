import { moda } from './renglones';
import { Bloque, EntradaMarcador, Linea, Tramo, textoDe } from './tipos';

const FIN_ORACION = /[.!?…:;][\])"»”’']*\d{0,3}$/;
export const VINETA = /^([•·▪◦‣∙]|[-–]\s|\(?\d{1,3}[.)]\s|[a-z]\)\s)/;
export const NOTA = /^\s*(\[\d{1,4}\]|\d{1,3})(?:[.)](?=\s)|(?=\s|$))/;
/** El número con que empieza una nota. LaTeX lo pega a la primera palabra: "¹Lo demostró". */
export function marcaDe(b: { tramos: Tramo[] }): string | undefined {
  const [t] = b.tramos;
  const sola = t?.sup && /^\s*(\[\d{1,4}\]|\d{1,3})\s*$/.exec(t.texto);
  return sola ? sola[1] : NOTA.exec(textoDe(b))?.[1];
}
const TITULO =
  /^(cap[ií]tulo|parte|pr[oó]logo|ep[ií]logo|introducci[oó]n|ap[eé]ndice|prefacio|chapter|part|prologue|epilogue|introduction|appendix|preface|notas|notes|glosario|glossary|bibliograf[ií]a|bibliography|agradecimientos)(\s+[\wáéíóú]+)?\s*[.:—-]?\s*.{0,60}$/i;

export const normal = (t: string) =>
  t
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

/** Saca los títulos corridos y los números de página que se repiten en los bordes. */
export function quitarEncabezados(paginas: Linea[][], altos: number[], cuerpo: number): number {
  const clave = (l: Linea) =>
    (l.top < altos[l.pagina] / 2) +
    textoDe(l).trim().toLowerCase().replace(/\s+/g, ' ').replace(/\d+/g, '#');
  // lo que está en letra grande es un título de capítulo, no un encabezado
  const bordes = paginas.map((ls, n) =>
    ls.filter(
      (l) => (l.bottom < altos[n] * 0.13 || l.top > altos[n] * 0.87) && l.tam < cuerpo * 1.15,
    ),
  );
  const cuenta = new Map<string, number>();
  for (const b of bordes)
    for (const k of new Set(b.map(clave))) cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
  const minimo = Math.max(3, paginas.length * 0.04);

  // "4  Título de sección": el número acompaña a la página con un desfase fijo
  const numeros = (l: Linea) =>
    (
      textoDe(l)
        .trim()
        .match(/^\d{1,4}(?=\s)|(?<=\s)\d{1,4}$|^\d{1,4}$/g) ?? []
    ).map(Number);
  const desfases = new Map<number, number>();
  bordes.forEach((b, n) => {
    for (const d of new Set(b.flatMap(numeros).map((v) => v - n)))
      desfases.set(d, (desfases.get(d) ?? 0) + 1);
  });
  const [desfase, veces] = [...desfases].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  const hayFolio = veces >= Math.max(4, paginas.length * 0.3);

  let quitados = 0;
  paginas.forEach((ls, n) => {
    const fuera = new Set(
      bordes[n].filter((l) => {
        const t = textoDe(l).trim();
        return (
          /^[-–—\s]*(\d{1,4}|[ivxlc]{1,7})[-–—\s]*$/i.test(t) ||
          (hayFolio && t.length < 90 && numeros(l).includes(n + desfase)) ||
          (cuenta.get(clave(l)) ?? 0) >= minimo
        );
      }),
    );
    quitados += fuera.size;
    paginas[n] = ls.filter((l) => !fuera.has(l));
  });
  return quitados;
}

/** Bordes de cada columna; las páginas pares e impares se miden aparte. */
function marcarMargenes(lineas: Linea[]): void {
  const grupos = new Map<string, Linea[]>();
  for (const l of lineas) {
    const k = `${l.pagina % 2}-${l.columna}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k)!.push(l);
  }
  for (const g of grupos.values()) {
    const izq = moda(
      g.map((l) => l.x0),
      2,
    );
    const der = Math.max(
      moda(
        g.map((l) => l.x1),
        2,
      ),
      izq + 50,
    );
    for (const l of g) [l.margen, l.derecha] = [izq, der];
  }
}

function esTitulo(
  l: Linea,
  cuerpo: number,
  ant: Linea | undefined,
  sig: Linea | undefined,
): boolean {
  const t = textoDe(l).trim();
  if (!t || t.length > 120 || !/[\p{L}\d]/u.test(t)) return false;
  const abierto = /[,;]$/.test(t);
  if (l.tam >= cuerpo * 1.15 && !abierto) return true;
  const aislado =
    (!ant || ant.pagina !== l.pagina || l.top - ant.bottom > cuerpo) &&
    (!sig || sig.pagina !== l.pagina || sig.top - l.bottom > cuerpo * 0.8);
  if (!aislado || l.tam < cuerpo * 0.95 || t.length >= 80) return false;
  if (TITULO.test(t) && !abierto) return true;
  const negras = l.tramos.reduce((n, x) => n + (x.negrita ? x.texto.length : 0), 0);
  const centrado =
    Math.abs((l.x0 + l.x1) / 2 - (l.margen + l.derecha) / 2) < 12 && l.x0 > l.margen + 20;
  const mayusculas = t === t.toUpperCase() && t !== t.toLowerCase();
  return (negras > 0.8 * textoDe(l).length || (centrado && mayusculas)) && !/[.,]$/.test(t);
}

/** ¿Empieza un párrafo nuevo en b, siendo a el renglón anterior? */
function cortaParrafo(a: Linea, b: Linea, interlinea: number): boolean {
  const [ta, tb] = [textoDe(a).trim(), textoDe(b).trim()];
  if (Math.abs(a.tam - b.tam) > 0.1 * Math.max(a.tam, b.tam) || VINETA.test(tb)) return true;
  const fin = FIN_ORACION.test(ta);
  if (b.tramos[0].sup && marcaDe(b) && (fin || /(<<|↩)$/.test(ta))) return true;
  const sangria = b.x0 - b.margen > 0.7 * b.tam;
  const sangriaA = a.x0 - a.margen > 0.7 * a.tam;
  const corta = a.x1 < a.derecha - 0.1 * (a.derecha - a.margen);
  if (a.pagina === b.pagina && a.banda === b.banda && a.columna === b.columna) {
    if (b.top - a.top > interlinea * 1.4) return true;
    // en una lista los renglones que siguen van corridos: la frase no terminó y llegaba al borde
    if (sangria && !(sangriaA && Math.abs(a.x0 - b.x0) < 2)) return fin || corta;
    if (sangria && sangriaA && fin && (corta || /^[—–]/.test(tb))) return true;
    return fin && corta;
  }
  if (/^\p{Ll}/u.test(tb)) return false;
  return fin && (sangria || corta);
}

/** Pega un renglón al párrafo y resuelve el guion de corte. */
function unir(tramos: Tramo[], nuevos: Tramo[], vocabulario: Map<string, number>): Tramo[] {
  if (!tramos.length) return nuevos.map((t) => ({ ...t }));
  const ultimo = tramos[tramos.length - 1];
  let texto = ultimo.texto.trimEnd();
  let separador = /[—/]$/.test(texto) && !texto.endsWith(' —') ? '' : ' ';
  const izq = /(\p{L}+)[-\u00ad\u2010]$/u.exec(texto)?.[1];
  const der = /^\p{L}+/u.exec(nuevos[0].texto)?.[0];
  if (izq && der && /^\p{Ll}/u.test(der)) {
    // "franco-argentino" conserva el guion si así aparece en el resto del libro
    const veces = (p: string) => vocabulario.get(p.toLowerCase()) ?? 0;
    if (veces(`${izq}-${der}`) <= veces(izq + der)) texto = texto.slice(0, -1);
    separador = '';
  }
  const previos = tramos.slice(0, -1);
  const [n, ...resto] = nuevos;
  if (
    ultimo.negrita === n.negrita &&
    ultimo.cursiva === n.cursiva &&
    ultimo.sup === n.sup &&
    !ultimo.sub === !n.sub
  ) {
    return [...previos, { ...ultimo, texto: texto + separador + n.texto }, ...resto];
  }
  return [...previos, { ...ultimo, texto: texto + separador }, ...nuevos];
}

/**
 * Aparta las notas al pie: letra más chica al final de la hoja, que empieza con un número. Así no
 * cortan el párrafo que sigue en la hoja siguiente.
 */
export function separarPies(paginas: Linea[][], cuerpo: number): Linea[] {
  const pies: Linea[] = [];
  paginas.forEach((ls, n) => {
    let i = ls.length;
    while (i && ls[i - 1].tam < cuerpo * 0.93) i--;
    // una hoja entera en letra chica es un apéndice, no un pie
    if (!i || i === ls.length) return;
    const grupo = ls.slice(i);
    const primera = grupo.findIndex((l) => marcaDe(l) || /^\s*[*†]/.test(textoDe(l)));
    const sigue = pies.at(-1)?.pagina === n - 1 && /^\p{Ll}/u.test(textoDe(grupo[0]).trim());
    if (primera !== 0 && !sigue) return;
    pies.push(...grupo);
    paginas[n] = ls.slice(0, i);
  });
  return pies;
}

function armarPies(lineas: Linea[], vocabulario: Map<string, number>): Bloque[] {
  const bloques: Bloque[] = [];
  let numero = 0;
  let pagina = -1;
  for (const l of lineas) {
    const t = textoDe(l);
    const marca = marcaDe(l);
    const n = Number(marca?.replace(/\D/g, ''));
    // "20 años después" al empezar un renglón no es otra nota
    const nueva =
      /^\s*[*†]/.test(t) ||
      (!!marca && (l.tramos[0].sup || marca[0] === '[' || n === numero + 1 || l.pagina !== pagina));
    const ultimo = bloques.at(-1);
    if (nueva || !ultimo) {
      const tramos = l.tramos.map((x) => ({ ...x }));
      bloques.push({ tipo: 'p', pagina: l.pagina, tramos, nivel: 0, tam: l.tam, pie: true });
      if (marca) numero = n;
    } else ultimo.tramos = unir(ultimo.tramos, l.tramos, vocabulario);
    pagina = l.pagina;
  }
  return bloques;
}

/** `extras` son las imágenes y tablas de cada página, con su altura. */
export function armarBloques(
  paginas: Linea[][],
  extras: { top: number; bloque: Bloque }[][],
  cuerpo: number,
  marcadores: EntradaMarcador[],
): Bloque[] {
  for (const l of paginas.flat()) for (const t of l.tramos) if (t.sup) t.pagina = l.pagina;
  const pies = separarPies(paginas, cuerpo);
  const lineas = paginas.flat();
  marcarMargenes(lineas);
  const vocabulario = new Map<string, number>();
  for (const l of [...lineas, ...pies]) {
    for (const p of textoDe(l)
      .toLowerCase()
      .match(/\p{L}+(?:-\p{L}+)*/gu) ?? []) {
      vocabulario.set(p, (vocabulario.get(p) ?? 0) + 1);
    }
  }
  const saltos: number[] = [];
  for (let i = 1; i < lineas.length; i++) {
    const [a, b] = [lineas[i - 1], lineas[i]];
    const d = b.top - a.top;
    const juntas = a.pagina === b.pagina && a.banda === b.banda && a.columna === b.columna;
    if (
      juntas &&
      d > 0 &&
      d < cuerpo * 3 &&
      Math.abs(a.tam - cuerpo) < 1 &&
      Math.abs(b.tam - cuerpo) < 1
    )
      saltos.push(d);
  }
  const interlinea = saltos.length ? moda(saltos, 0.5) : cuerpo * 1.3;

  const bloques: Bloque[] = [];
  const pendientes = extras.map((e) => [...e].sort((a, b) => a.top - b.top));
  let actual: Bloque | null = null;
  let previa: Linea | undefined;
  const cerrar = () => {
    if (actual && textoDe(actual).trim()) bloques.push(actual);
    actual = null;
  };
  // las imágenes y tablas entran entre párrafos, nunca en medio de uno
  const soltar = (pagina: number, hasta: number) => {
    const p = pendientes[pagina];
    while (p?.length && p[0].top <= hasta) bloques.push(p.shift()!.bloque);
  };
  const nuevo = (tipo: 'p' | 'h', l: Linea): Bloque => ({
    tipo,
    pagina: l.pagina,
    tramos: l.tramos.map((t) => ({ ...t })),
    nivel: 0,
    tam: l.tam,
  });

  let pagina = 0;
  lineas.forEach((l, i) => {
    for (; pagina < l.pagina; pagina++) {
      if (!pendientes[pagina]?.length) continue;
      cerrar();
      soltar(pagina, Infinity);
    }
    // una fórmula corta la frase en su lugar, aunque el párrafo siga después
    const primera = pendientes[l.pagina]?.[0];
    let trasFormula = !!bloques.at(-1)?.formula && !actual;
    if (primera?.bloque.formula && primera.top <= l.top) {
      cerrar();
      soltar(l.pagina, l.top);
      trasFormula = !!bloques.at(-1)?.formula;
    }
    const abierto = actual as Bloque | null;
    if (esTitulo(l, cuerpo, previa, lineas[i + 1])) {
      const sigue =
        abierto?.tipo === 'h' &&
        abierto.pagina === l.pagina &&
        Math.abs(abierto.tam - l.tam) < 0.6 &&
        l.top - previa!.bottom < l.tam * 1.1;
      if (abierto && sigue) abierto.tramos = unir(abierto.tramos, l.tramos, vocabulario);
      else {
        cerrar();
        soltar(l.pagina, l.top);
        actual = nuevo('h', l);
      }
    } else if (!abierto || abierto.tipo === 'h' || cortaParrafo(previa!, l, interlinea)) {
      cerrar();
      soltar(l.pagina, l.top);
      actual = nuevo('p', l);
      if (trasFormula && l.x0 - l.margen < 0.7 * l.tam) actual.sigue = true;
    } else abierto.tramos = unir(abierto.tramos, l.tramos, vocabulario);
    previa = l;
  });
  cerrar();
  pendientes.forEach((_, n) => soltar(n, Infinity));
  asignarNiveles(bloques, marcadores);
  for (const pie of armarPies(pies, vocabulario)) {
    let i = bloques.length;
    while (i && bloques[i - 1].pagina > pie.pagina) i--;
    bloques.splice(i, 0, pie);
  }
  return bloques;
}

const NUMERO_DE_CAPITULO =
  /^(cap[ií]tulo|lecci[oó]n|unidad|tema|chapter|lesson|unit)\s+([\divxlc]+|\p{L}{3,12})[.:]?$/iu;

/** Primero mandan los marcadores del PDF; si no hay, el tamaño de la letra. */
function asignarNiveles(bloques: Bloque[], marcadores: EntradaMarcador[]): void {
  const tams = [
    ...new Set(bloques.filter((b) => b.tipo === 'h').map((b) => Math.round(b.tam))),
  ].sort((a, b) => b - a);
  const hayIndice = marcadores.length >= 2;
  const niveles = marcadores.map((m) => m.nivel);
  const base = Math.min(...niveles, Infinity);
  const fondo = Math.max(...niveles, 0) - (hayIndice ? base : 0);
  for (const b of bloques) {
    if (b.tipo !== 'h' && b.tipo !== 'p') continue;
    const n = normal(textoDe(b));
    const deLaPagina = marcadores
      .filter((m) => m.pagina === b.pagina)
      .map((m) => ({ ...m, t: normal(m.titulo) }));
    if (
      b.tipo === 'p' &&
      hayIndice &&
      n &&
      textoDe(b).length < 120 &&
      deLaPagina.some((m) => m.t === n)
    )
      b.tipo = 'h';
    if (b.tipo !== 'h') continue;
    const iguales = deLaPagina.filter(
      (m) => m.t && n && (m.t === n || (n.length > 5 && (m.t.endsWith(n) || n.endsWith(m.t)))),
    );
    const nivel = iguales.length
      ? Math.min(...iguales.map((m) => m.nivel)) - base + 1
      : hayIndice
        ? fondo + 2
        : tams.indexOf(Math.round(b.tam)) + 1;
    b.nivel = Math.min(6, nivel);
  }
  // "Capítulo 1" y abajo, más grande, su nombre: es un solo título
  for (let i = bloques.length - 2; i >= 0; i--) {
    const [a, b] = [bloques[i], bloques[i + 1]];
    if (a.tipo !== 'h' || b.tipo !== 'h' || a.pagina !== b.pagina || a.nivel < b.nivel) continue;
    if (!NUMERO_DE_CAPITULO.test(textoDe(a).trim())) continue;
    const fin = a.tramos[a.tramos.length - 1];
    fin.texto = fin.texto.trimEnd().replace(/[.:]?$/, '. ');
    bloques.splice(i, 2, { ...b, tramos: [...a.tramos, ...b.tramos] });
  }
}
