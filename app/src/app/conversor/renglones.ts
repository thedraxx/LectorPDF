import { Caja, Caracter, Linea, Palabra, PaginaLeida, Tramo, textoDe } from './tipos';

const LIGADURAS: Record<string, string> = {
  ﬁ: 'fi',
  ﬂ: 'fl',
  ﬀ: 'ff',
  ﬃ: 'ffi',
  ﬄ: 'ffl',
  '\u200b': '',
};
const sinLigaduras = (t: string) => t.replace(/[ﬁﬂﬀﬃﬄ\u200b]/g, (c) => LIGADURAS[c]);

/** El valor más repetido, después de redondear. */
export function moda(valores: Iterable<number>, paso = 1): number {
  const cuenta = new Map<number, number>();
  let [mejor, veces] = [0, 0];
  for (const v of valores) {
    const k = Math.round(v / paso) * paso;
    const n = (cuenta.get(k) ?? 0) + 1;
    cuenta.set(k, n);
    if (n > veces) [mejor, veces] = [k, n];
  }
  return mejor;
}

const mediana = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

/** Une letras vecinas en palabras. Un cambio de estilo también separa, aunque no haya espacio. */
export function armarPalabras(caracteres: Caracter[]): Palabra[] {
  const filas: Caracter[][] = [];
  for (const c of [...caracteres].sort((a, b) => a.bottom - b.bottom)) {
    const fila = filas.at(-1);
    if (fila && c.bottom - fila[fila.length - 1].bottom <= 1) fila.push(c);
    else filas.push([c]);
  }
  const palabras: Palabra[] = [];
  for (const fila of filas) {
    let actual: Palabra | null = null;
    let previo: Caracter | null = null;
    for (const c of fila.sort((a, b) => a.x0 - b.x0)) {
      // algunos PDF imitan la negrita escribiendo dos veces la misma letra
      if (previo && previo.texto === c.texto && Math.abs(previo.x0 - c.x0) < 0.12 * c.tam) continue;
      previo = c;
      if (!c.texto.trim()) {
        actual = null;
        continue;
      }
      const sigue: boolean =
        !!actual &&
        c.x0 - actual.x1 <= 0.15 * c.tam &&
        Math.abs(actual.tam - c.tam) < 0.3 &&
        actual.negrita === c.negrita &&
        actual.cursiva === c.cursiva &&
        !actual.mate === !c.mate;
      if (actual && sigue) {
        actual.texto += c.texto;
        actual.x1 = Math.max(actual.x1, c.x1);
      } else palabras.push((actual = { ...c }));
    }
  }
  return palabras;
}

/** Agrupa las palabras que comparten renglón (tolera superíndices). */
export function armarLineas(palabras: Palabra[], pagina: number, cuerpo: number): Linea[] {
  const grupos: { w: Palabra[]; top: number; bottom: number; largo: number }[] = [];
  for (const p of [...palabras].sort((a, b) => a.top - b.top || a.x0 - b.x0)) {
    const g = grupos
      .slice(-4)
      .reverse()
      .find((q) => {
        const comun = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        return comun > 0.5 * Math.min(p.bottom - p.top, q.bottom - q.top);
      });
    if (!g) grupos.push({ w: [p], top: p.top, bottom: p.bottom, largo: p.texto.length });
    else {
      g.w.push(p);
      // la altura la fija la palabra más larga, no un superíndice
      if (p.texto.length > g.largo)
        Object.assign(g, { top: p.top, bottom: p.bottom, largo: p.texto.length });
    }
  }
  const lineas = grupos.map((g): Linea => {
    const ws = g.w.sort((a, b) => a.x0 - b.x0);
    // un renglón con muchas versalitas sigue siendo del cuerpo, aunque tenga más letra chica
    const letras = ws.flatMap((w) => Array<number>(w.texto.length).fill(w.tam));
    const delCuerpo = letras.filter((t) => Math.abs(t - cuerpo) < 0.6);
    const tam = moda(delCuerpo.length > 0.3 * letras.length ? delCuerpo : letras, 0.5);
    const normales = ws.filter((w) => Math.abs(w.tam - tam) < 1);
    const base = mediana((normales.length ? normales : ws).map((w) => w.bottom));
    const tramos: Tramo[] = [];
    ws.forEach((w, i) => {
      const sup = w.tam < tam * 0.8 && w.bottom < base - 0.05 * tam && w.texto.length <= 6;
      const vecina = ws[i - 1];
      // "x²": al lado de una letra de fórmula es un exponente, no una nota
      const mate = !!(w.mate || vecina?.mate);
      const sub = mate && w.tam < tam * 0.8 && w.bottom > base + 0.04 * tam && !sup;
      const espacio = i && w.x0 - ws[i - 1].x1 > 0.12 * tam ? ' ' : '';
      const ultimo = tramos.at(-1);
      const texto = sinLigaduras(w.texto);
      if (
        ultimo &&
        ultimo.negrita === w.negrita &&
        ultimo.cursiva === w.cursiva &&
        ultimo.sup === sup &&
        !ultimo.sub === !sub
      ) {
        ultimo.texto += espacio + texto;
      } else {
        if (ultimo) ultimo.texto += espacio;
        tramos.push({
          texto,
          negrita: w.negrita,
          cursiva: w.cursiva,
          sup,
          ...(sub && { sub }),
          ...(sup && mate && { mate }),
        });
      }
    });
    return {
      tramos,
      tam,
      pagina,
      x0: ws[0].x0,
      x1: Math.max(...ws.map((w) => w.x1)),
      top: g.top,
      bottom: g.bottom,
      margen: 0,
      derecha: 0,
      banda: 0,
      columna: 0,
    };
  });
  return unirCapitulares(lineas, cuerpo);
}

/** Capitular: una letra enorme que abre el párrafo. */
function unirCapitulares(lineas: Linea[], cuerpo: number): Linea[] {
  const sueltas = new Set(
    lineas.filter((l) => /^\p{L}$/u.test(textoDe(l).trim()) && l.tam > cuerpo * 1.8),
  );
  if (!sueltas.size) return lineas;
  const salida = lineas.filter((l) => !sueltas.has(l));
  for (const l of salida) {
    for (const c of sueltas) {
      if (l.x0 >= c.x1 - 1 && l.x0 < c.x1 + 2 * cuerpo && l.bottom > c.top && l.top < c.bottom) {
        l.tramos.unshift({ texto: textoDe(c).trim(), negrita: false, cursiva: false, sup: false });
        l.x0 = c.x0;
        sueltas.delete(c);
      }
    }
  }
  return [...salida, ...sueltas];
}

/** La x del canal entre dos columnas, o null si la página tiene una sola. */
export function buscarCanal(palabras: Palabra[], ancho: number): number | null {
  if (palabras.length < 60) return null;
  const limite = Math.max(2, palabras.length * 0.02);
  let mejor: [number, number] | null = null;
  let actual: [number, number] | null = null;
  for (let x = Math.floor(ancho * 0.35); x < ancho * 0.65; x += 2) {
    if (palabras.filter((w) => w.x0 < x && x < w.x1).length > limite) {
      actual = null;
      continue;
    }
    actual = [actual?.[0] ?? x, x];
    if (!mejor || actual[1] - actual[0] > mejor[1] - mejor[0]) mejor = actual;
  }
  if (!mejor || mejor[1] - mejor[0] < 6) return null;
  const x = (mejor[0] + mejor[1]) / 2;
  const izq = palabras.filter((w) => w.x1 <= x);
  const der = palabras.filter((w) => w.x0 >= x);
  if (Math.min(izq.length, der.length) < 0.25 * palabras.length) return null;
  // la columna derecha tiene que arrancar siempre en la misma x
  const filas = new Map<number, number>();
  for (const w of der) {
    const k = Math.round(w.top / 4);
    filas.set(k, Math.min(filas.get(k) ?? Infinity, w.x0));
  }
  if (filas.size < 8) return null;
  const inicios = [...filas.values()];
  const borde = moda(inicios, 3);
  return inicios.filter((v) => Math.abs(v - borde) <= 4).length < 0.5 * filas.size ? null : x;
}

/** Renglones de la página en orden de lectura. */
export function ordenarPagina(palabras: Palabra[], pagina: number, ancho: number, cuerpo: number) {
  const canal = buscarCanal(palabras, ancho);
  if (canal === null) {
    const lineas = armarLineas(palabras, pagina, cuerpo).sort((a, b) => a.top - b.top);
    return { lineas, columnas: false };
  }
  const cruzan = palabras.filter((w) => w.x0 < canal && canal < w.x1);
  const esAncha = (w: Palabra) => {
    const medio = (w.top + w.bottom) / 2;
    return cruzan.some((c) => c.top <= medio && medio <= c.bottom);
  };
  const enteras = armarLineas(palabras.filter(esAncha), pagina, cuerpo);
  const resto = palabras.filter((w) => !esAncha(w));
  const izq = armarLineas(
    resto.filter((w) => w.x0 < canal),
    pagina,
    cuerpo,
  );
  const der = armarLineas(
    resto.filter((w) => w.x0 >= canal),
    pagina,
    cuerpo,
  );
  [izq, der, enteras].forEach((grupo, i) => {
    for (const l of grupo) {
      l.columna = i + 1;
      // un título a todo el ancho separa lo de arriba de lo de abajo
      l.banda = enteras.filter((c) => c.top < l.top).length;
    }
  });
  const lineas = [...izq, ...der, ...enteras].sort(
    (a, b) => a.banda - b.banda || a.columna - b.columna || a.top - b.top,
  );
  return { lineas, columnas: true };
}

const agrupar = (v: number[]) => {
  const salida: number[] = [];
  for (const n of [...v].sort((a, b) => a - b))
    if (!salida.length || n - salida[salida.length - 1] > 3) salida.push(n);
  return salida;
};

/** Tablas con bordes dibujados: cada grupo de trazos que se tocan forma una grilla. */
export function buscarTablas(
  p: PaginaLeida,
  palabras: Palabra[],
): (Caja & { filas: string[][] })[] {
  if (p.trazos.length < 6 || p.trazos.length > 3000) return [];
  const grupos: Caja[][] = [];
  for (const t of p.trazos) {
    const toca = (c: Caja) =>
      t.x0 <= c.x1 + 2 && t.x1 >= c.x0 - 2 && t.top <= c.bottom + 2 && t.bottom >= c.top - 2;
    const unidos = grupos.filter((g) => g.some(toca));
    for (const g of unidos) grupos.splice(grupos.indexOf(g), 1);
    grupos.push([t, ...unidos.flat()]);
  }
  return grupos.flatMap((g) => {
    const xs = agrupar(g.filter((c) => c.x1 - c.x0 < 1.5).map((c) => c.x0));
    const ys = agrupar(g.filter((c) => c.bottom - c.top < 1.5).map((c) => c.top));
    if (xs.length < 3 || ys.length < 3) return [];
    const filas = ys.slice(1).map((y1, f) =>
      xs.slice(1).map((x1, c) => {
        const celda = palabras.filter((w) => {
          const [mx, my] = [(w.x0 + w.x1) / 2, (w.top + w.bottom) / 2];
          return mx > xs[c] && mx <= x1 && my > ys[f] && my <= y1;
        });
        return armarLineas(celda, 0, 10)
          .sort((a, b) => a.top - b.top)
          .map(textoDe)
          .join(' ')
          .trim();
      }),
    );
    if (filas.flat().filter(Boolean).length < 0.4 * filas.flat().length) return [];
    return [{ x0: xs[0], x1: xs[xs.length - 1], top: ys[0], bottom: ys[ys.length - 1], filas }];
  });
}
