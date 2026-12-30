import { Caja } from './tipos';

/** La hoja en grises. `umbral` separa la tinta del papel. */
export interface Hoja {
  grises: Uint8Array;
  ancho: number;
  alto: number;
  umbral: number;
  /** El tono del papel. */
  papel: number;
}

export function enGrises({ data, width, height }: ImageData): Hoja {
  const grises = new Uint8Array(width * height);
  for (let i = 0; i < grises.length; i++)
    grises[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
  const muestra = grises.filter((_, i) => i % 97 === 0).sort();
  const en = (parte: number) => muestra[Math.floor((muestra.length - 1) * parte)];
  const papel = en(0.8);
  // en una hoja casi vacía lo más oscuro de la muestra es ruido del papel, no tinta
  const umbral = Math.min((en(0.01) + papel) / 2, 0.72 * papel);
  return { grises, ancho: width, alto: height, umbral, papel };
}

/**
 * La parte levantada de un renglón, donde van los números de las notas. Parte de `semilla` y se
 * extiende por las letras vecinas mientras ninguna baje hasta la base.
 */
export function buscarAlzado(
  h: Hoja,
  semilla: { x0: number; x1: number },
  limites: { x0: number; x1: number },
  base: (x: number) => number,
  fila: number,
): Caja | null {
  const [desde, hasta] = [
    Math.max(0, Math.floor(limites.x0)),
    Math.min(h.ancho, Math.ceil(limites.x1)),
  ];
  // letras: columnas seguidas con tinta
  const letras: Caja[] = [];
  let abierta: Caja | null = null;
  for (let x = desde; x < hasta; x++) {
    const b = base(x);
    let [top, bottom] = [Infinity, -1];
    const fin = Math.min(h.alto - 1, Math.round(b + 0.15 * fila));
    for (let y = Math.max(0, Math.round(b - 1.05 * fila)); y <= fin; y++) {
      if (h.grises[y * h.ancho + x] >= h.umbral) continue;
      top = Math.min(top, y);
      bottom = y;
    }
    if (bottom < 0) {
      abierta = null;
      continue;
    }
    if (!abierta) letras.push((abierta = { x0: x, x1: x + 1, top, bottom }));
    else {
      abierta.x1 = x + 1;
      abierta.top = Math.min(abierta.top, top);
      abierta.bottom = Math.max(abierta.bottom, bottom);
    }
  }
  const alzada = (l?: Caja) =>
    !!l && l.bottom < base(l.x0) - 0.13 * fila && l.bottom - l.top > 0.28 * fila;
  const medio = (semilla.x0 + semilla.x1) / 2;
  let i = letras.findIndex((l) => l.x1 >= medio);
  if (!alzada(letras[i])) i = letras.findIndex((l) => l.x1 >= semilla.x0 && alzada(l));
  if (i < 0 || letras[i].x0 > semilla.x1) return null;
  let j = i;
  while (alzada(letras[i - 1])) i--;
  while (alzada(letras[j + 1])) j++;
  const todas = letras.slice(i, j + 1);
  return {
    x0: todas[0].x0,
    x1: todas[todas.length - 1].x1,
    top: Math.min(...todas.map((l) => l.top)),
    bottom: Math.max(...todas.map((l) => l.bottom)),
  };
}

/** Fotos y dibujos: manchas grandes de tinta que no son texto. Las medidas van en píxeles. */
export function buscarFotos(h: Hoja, texto: Caja[]): Caja[] {
  const lado = Math.max(4, Math.round(h.alto / 130));
  const [cols, filas] = [Math.floor(h.ancho / lado), Math.floor(h.alto / lado)];
  const llena = new Uint8Array(cols * filas);
  for (let f = 0; f < filas; f++)
    for (let c = 0; c < cols; c++) {
      let n = 0;
      for (let y = f * lado; y < (f + 1) * lado; y += 2)
        for (let x = c * lado; x < (c + 1) * lado; x += 2)
          n += +(h.grises[y * h.ancho + x] < h.umbral);
      llena[f * cols + c] = +(n > 0.06 * (lado / 2) ** 2);
    }
  for (const t of texto) {
    const [f0, f1] = [Math.floor(t.top / lado), Math.min(filas - 1, Math.floor(t.bottom / lado))];
    const [c0, c1] = [Math.floor(t.x0 / lado), Math.min(cols - 1, Math.floor(t.x1 / lado))];
    for (let f = Math.max(0, f0); f <= f1; f++)
      for (let c = Math.max(0, c0); c <= c1; c++) llena[f * cols + c] = 0;
  }
  const vista = new Uint8Array(cols * filas);
  const salida: Caja[] = [];
  for (let i = 0; i < llena.length; i++) {
    if (!llena[i] || vista[i]) continue;
    const pila = [i];
    vista[i] = 1;
    let [n, c0, c1, f0, f1] = [0, cols, 0, filas, 0];
    while (pila.length) {
      const k = pila.pop()!;
      const [f, c] = [Math.floor(k / cols), k % cols];
      n++;
      [c0, c1, f0, f1] = [Math.min(c0, c), Math.max(c1, c), Math.min(f0, f), Math.max(f1, f)];
      for (let df = -2; df <= 2; df++)
        for (let dc = -2; dc <= 2; dc++) {
          const [g, d] = [f + df, c + dc];
          const q = g * cols + d;
          if (g < 0 || d < 0 || g >= filas || d >= cols || vista[q] || !llena[q]) continue;
          vista[q] = 1;
          pila.push(q);
        }
    }
    const [w, a] = [c1 - c0 + 1, f1 - f0 + 1];
    // la sombra del escáner es una franja pegada al borde
    const enBorde = c0 <= 1 || f0 <= 1 || c1 >= cols - 2 || f1 >= filas - 2;
    const franja = Math.min(w / cols, a / filas) < 0.15;
    if (w < 0.12 * cols || a < 0.08 * filas || n < 0.2 * w * a || (enBorde && franja)) continue;
    salida.push({
      x0: c0 * lado,
      x1: (c1 + 1) * lado,
      top: f0 * lado,
      bottom: (f1 + 1) * lado,
    });
  }
  return salida;
}

/** Las guías de puntos de un índice ("Capítulo 1 ........ 9"), que arruinan la lectura. */
export function buscarGuias(h: Hoja, fila: number): Caja[] {
  const tope = Math.max(3, Math.round(0.22 * fila));
  const { grises, ancho, alto, umbral } = h;
  const vista = new Uint8Array(grises.length);
  const puntos: Caja[] = [];
  for (let i = 0; i < grises.length; i++) {
    if (vista[i] || grises[i] >= umbral) continue;
    const pila = [i];
    vista[i] = 1;
    let [x0, x1, top, bottom] = [ancho, 0, alto, 0];
    while (pila.length) {
      const k = pila.pop()!;
      const [x, y] = [k % ancho, Math.floor(k / ancho)];
      [x0, x1] = [Math.min(x0, x), Math.max(x1, x)];
      [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [u, v] = [x + dx, y + dy];
          const q = v * ancho + u;
          if (u < 0 || v < 0 || u >= ancho || v >= alto || vista[q] || grises[q] >= umbral)
            continue;
          vista[q] = 1;
          pila.push(q);
        }
    }
    if (x1 - x0 < tope && bottom - top < tope && x1 > x0) puntos.push({ x0, x1, top, bottom });
  }
  const tiras: Caja[][] = [];
  for (const p of puntos.sort((a, b) => a.x0 - b.x0)) {
    const tira = tiras.find((t) => {
      const u = t[t.length - 1];
      return p.x0 - u.x1 < 0.8 * fila && p.x0 > u.x1 && Math.abs(p.bottom - u.bottom) < 0.12 * fila;
    });
    if (tira) tira.push(p);
    else tiras.push([p]);
  }
  return tiras
    .filter((t) => t.length >= 5)
    .map((t) => ({
      x0: t[0].x0 - 2,
      x1: t[t.length - 1].x1 + 3,
      top: Math.min(...t.map((p) => p.top)) - 2,
      bottom: Math.max(...t.map((p) => p.bottom)) + 3,
    }));
}

/** Una raya de diálogo a la izquierda de `x`: un trazo largo y fino, sin nada arriba ni abajo. */
export function buscarRaya(
  h: Hoja,
  x: number,
  base: number,
  fila: number,
  desde = 0,
): number | null {
  const [x0, x1] = [
    Math.max(0, Math.round(Math.max(desde + 1, x - 1.9 * fila))),
    Math.round(x) - 1,
  ];
  const [y0, y1] = [Math.max(0, Math.round(base - 0.9 * fila)), Math.round(base + 0.1 * fila)];
  let [izq, der, arriba, abajo, tinta] = [Infinity, -1, Infinity, -1, 0];
  for (let y = y0; y <= Math.min(y1, h.alto - 1); y++)
    for (let c = x0; c < x1; c++) {
      if (h.grises[y * h.ancho + c] >= h.umbral) continue;
      tinta++;
      [izq, der] = [Math.min(izq, c), Math.max(der, c)];
      [arriba, abajo] = [Math.min(arriba, y), Math.max(abajo, y)];
    }
  const [w, alto] = [der - izq + 1, abajo - arriba + 1];
  if (w < 0.3 * fila || w > 1.3 * fila || alto > 0.24 * fila || tinta < 0.35 * w * alto)
    return null;
  // a media altura de las letras, y no un subrayado
  const medio = (base - (arriba + abajo) / 2) / fila;
  return medio > 0.08 && medio < 0.5 ? izq : null;
}

/** La palabra empieza con una raya que se leyó como si no estuviera: "dijo" por "—dijo". */
export function empiezaConRaya(h: Hoja, x: number, base: number, fila: number): boolean {
  const [y0, y1] = [Math.max(0, Math.round(base - 0.9 * fila)), Math.round(base + 0.2 * fila)];
  let largo = 0;
  for (let c = Math.max(0, x - 3); c < Math.min(h.ancho, x + 1.2 * fila); c++) {
    let [arriba, abajo] = [-1, -1];
    for (let y = y0; y <= Math.min(y1, h.alto - 1); y++) {
      if (h.grises[y * h.ancho + c] >= h.umbral) continue;
      if (arriba < 0) arriba = y;
      abajo = y;
    }
    if (arriba < 0) {
      if (largo) break;
      continue;
    }
    const medio = (base - (arriba + abajo) / 2) / fila;
    if (abajo - arriba > 0.2 * fila || medio < 0.08 || medio > 0.5) break;
    largo++;
  }
  return largo >= 0.3 * fila;
}

/** El rectángulo que ocupa la tinta dentro de una zona, sin contar motas sueltas. */
export function tintaEn(h: Hoja, zona: Caja, margen: number): Caja | null {
  const [x0, x1] = [Math.max(0, Math.floor(zona.x0)), Math.min(h.ancho, Math.ceil(zona.x1))];
  const [y0, y1] = [Math.max(0, Math.floor(zona.top)), Math.min(h.alto, Math.ceil(zona.bottom))];
  if (x1 <= x0 || y1 <= y0) return null;
  const columnas = new Uint16Array(x1 - x0);
  const filas = new Uint16Array(y1 - y0);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (h.grises[y * h.ancho + x] < h.umbral) {
        columnas[x - x0]++;
        filas[y - y0]++;
      }
  const extremos = (v: Uint16Array) => {
    const con = Array.from(v.keys()).filter((i) => v[i] >= 2);
    return [con[0] ?? -1, con[con.length - 1] ?? -1];
  };
  const [[a, b], [c, d]] = [extremos(columnas), extremos(filas)];
  if (a < 0 || c < 0) return null;
  return {
    x0: Math.max(0, x0 + a - margen),
    x1: Math.min(h.ancho, x0 + b + margen),
    top: Math.max(zona.top, y0 + c - margen),
    bottom: Math.min(zona.bottom, y0 + d + margen),
  };
}
