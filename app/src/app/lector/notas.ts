/** Nota al pie que se muestra en un globo, sin salir de la página. */
export interface Nota {
  texto: string;
  /** Lugar de la marca en la ventana, para ubicar el globo. */
  marco: { left: number; right: number; top: number; bottom: number };
  destino: string;
  /** Se abrió con un clic: queda hasta que la cierren. */
  fija: boolean;
}

/** Un trozo de texto de una página de PDF. */
export interface Trozo {
  texto: string;
  x: number;
  y: number;
  alto: number;
}

const MARCA = /^[[(]?(\d{1,4}|[*†‡]{1,3})[\])]?$/;
const LARGO = 1500;

export const esMarca = (texto: string): boolean => MARCA.test(texto.trim());

/**
 * Marca con la que empieza un texto. Muchos PDF guardan juntas la marca y la frase que sigue:
 * "[12]. A la mañana" se lee como "[12]".
 */
export function marcaInicial(texto: string): string | null {
  return /^(\[\d{1,4}\]|\(\d{1,4}\)|\d{1,4}(?!\d)|[*†‡]{1,3})/.exec(texto.trim())?.[0] ?? null;
}

/** Saca la marca del principio y la flecha para volver del final. */
export function limpiarNota(texto: string, marca: string): string {
  let t = texto.replace(/\s+/g, ' ').trim();
  if (t.startsWith(marca)) t = t.slice(marca.length).replace(/^[.):\s]+/, '');
  t = t.replace(/\s*(<<|↩︎?|↑|\[?volver\]?)\s*$/i, '');
  return t.length > LARGO ? t.slice(0, LARGO).trimEnd() + '…' : t;
}

/**
 * Busca la nota en el texto de la página de destino. En un PDF no hay párrafos: son renglones
 * sueltos, y la nota sigue hasta la marca siguiente o hasta un hueco grande.
 */
export function notaEnPagina(trozos: Trozo[], marca: string, tope: number | null): string {
  const renglones: Trozo[] = [];
  for (const t of [...trozos]
    .filter((x) => x.texto.trim())
    .sort((a, b) => b.y - a.y || a.x - b.x)) {
    const ultimo = renglones.at(-1);
    // un superíndice queda un poco más arriba que su renglón
    if (ultimo && ultimo.y - t.y < 0.6 * Math.max(t.alto, ultimo.alto)) {
      ultimo.texto += t.x > ultimo.x ? ' ' + t.texto : '';
      if (t.x < ultimo.x) ultimo.texto = t.texto + ' ' + ultimo.texto;
      ultimo.x = Math.max(ultimo.x, t.x);
      ultimo.y = Math.min(ultimo.y, t.y);
      ultimo.alto = Math.max(ultimo.alto, t.alto);
    } else renglones.push({ ...t, texto: t.texto.trimStart() });
  }
  const abre = (r: Trozo) => r.texto.split(/\s/, 1)[0].replace(/[.:]$/, '');
  let i = renglones.findIndex((r) => abre(r) === marca && (tope === null || r.y <= tope + r.alto));
  if (i < 0) i = renglones.findIndex((r) => abre(r) === marca);
  if (i < 0) return '';

  let texto = renglones[i].texto;
  for (let j = i + 1; j < renglones.length && texto.length < LARGO; j++) {
    const [previo, r] = [renglones[j - 1], renglones[j]];
    // solo cuenta como nota nueva si usa el mismo estilo: [15] después de [14]
    const otra = esMarca(abre(r)) && /^\W/.test(abre(r)) === /^\W/.test(marca);
    if (otra || previo.y - r.y > 2.2 * previo.alto) break;
    // une las palabras cortadas al final del renglón
    texto =
      /\p{L}-$/u.test(texto) && /^\p{Ll}/u.test(r.texto)
        ? texto.slice(0, -1) + r.texto
        : `${texto} ${r.texto}`;
  }
  return limpiarNota(texto, marca);
}
