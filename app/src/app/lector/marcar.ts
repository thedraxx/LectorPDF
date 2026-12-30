import { soloLetras } from './ubicar';

/** Lugar en la ventana, para ubicar un globo al lado. */
export interface Marco {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const BLOQUE = 'p, li, dd, dt, td, h1, h2, h3, h4, h5, h6, blockquote, figcaption, div';

function* textosDe(raiz: Node): Generator<Text | Element> {
  const doc = raiz.ownerDocument ?? (raiz as Document);
  const recorrido = doc.createTreeWalker(raiz, 5 /* elementos y textos */);
  for (let n = recorrido.nextNode(); n; n = recorrido.nextNode()) {
    if (n.nodeType === 3 || n.nodeName.toLowerCase() === 'br') yield n as Text | Element;
  }
}

/**
 * Texto de un rango como se lee. `toString` pega el final de un renglón con el siguiente y no une
 * las palabras cortadas con guion.
 */
export function textoDeRango(rango: Range): string {
  const raiz = rango.commonAncestorContainer;
  if (raiz.nodeType === 3) return limpiar(rango.toString());
  let texto = '';
  let bloque: Element | null | undefined;
  let corte = false;
  for (const n of textosDe(raiz)) {
    if (!rango.intersectsNode(n)) continue;
    if (n.nodeType !== 3) {
      corte = true;
      continue;
    }
    const t = n as Text;
    const desde = t === rango.startContainer ? rango.startOffset : 0;
    const hasta = t === rango.endContainer ? rango.endOffset : t.length;
    const parte = t.data.slice(desde, hasta);
    if (!parte) continue;
    const suyo = t.parentElement?.closest(BLOQUE);
    if (texto && (corte || suyo !== bloque)) {
      if (/\p{L}[-\u00ad]$/u.test(texto) && /^\p{Ll}/u.test(parte)) texto = texto.slice(0, -1);
      else texto += ' ';
    }
    texto += parte;
    bloque = suyo;
    corte = false;
  }
  return limpiar(texto);
}

const limpiar = (t: string) =>
  t
    .replace(/\u00ad/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const LETRA = /[\p{L}\p{N}\p{M}]/u;

/** Con el dedo es difícil acertarle al borde: si una palabra quedó a medias, entra completa. */
export function conPalabrasEnteras(original: Range): Range {
  const r = original.cloneRange();
  const { startContainer: a, endContainer: b } = r;
  if (a.nodeType === 3) {
    const { data } = a as Text;
    let i = r.startOffset;
    if (LETRA.test(data[i] ?? '')) while (i > 0 && LETRA.test(data[i - 1])) i--;
    r.setStart(a, i);
  }
  if (b.nodeType === 3) {
    const { data } = b as Text;
    let i = r.endOffset;
    if (i > 0 && LETRA.test(data[i - 1])) while (i < data.length && LETRA.test(data[i])) i++;
    r.setEnd(b, i);
  }
  return r;
}

/** Cuántos caracteres hay desde el comienzo de `raiz` hasta un punto. */
export function caracteresHasta(raiz: Node, nodo: Node, lugar: number): number {
  const r = (raiz.ownerDocument ?? document).createRange();
  r.selectNodeContents(raiz);
  r.setEnd(nodo, lugar);
  return r.toString().length;
}

/** El camino inverso: de caracteres contados a un rango. */
export function rangoEntre(raiz: Node, desde: number, hasta: number): Range | null {
  const r = (raiz.ownerDocument ?? document).createRange();
  let leidos = 0;
  let empezo = false;
  for (const n of textosDe(raiz)) {
    if (n.nodeType !== 3) continue;
    const t = n as Text;
    // en el borde entre dos nodos, el comienzo va en el siguiente y el final en el anterior
    if (!empezo && desde < leidos + t.length) {
      r.setStart(t, desde - leidos);
      empezo = true;
    }
    if (empezo && hasta <= leidos + t.length) {
      r.setEnd(t, hasta - leidos);
      return r;
    }
    leidos += t.length;
  }
  return null;
}

/** Con menos letras, el mismo texto puede estar en cualquier parte. */
const MINIMO = 16;

/** Encuentra un pasaje por sus letras: entre un PDF y su EPUB cambian espacios y guiones. */
export function rangoDelTexto(raiz: Node, texto: string): Range | null {
  const buscado = soloLetras(texto);
  if (buscado.length < MINIMO) return null;
  const tramos: { nodo: Text; desde: number }[] = [];
  let letras = '';
  for (const n of textosDe(raiz)) {
    if (n.nodeType !== 3) continue;
    tramos.push({ nodo: n as Text, desde: letras.length });
    letras += soloLetras((n as Text).data);
  }
  const i = letras.indexOf(buscado);
  if (i < 0) return null;
  const punto = (letra: number, despues: boolean): [Text, number] => {
    const t = tramos.filter((x) => x.desde <= letra).at(-1)!;
    let faltan = letra - t.desde;
    let lugar = 0;
    for (const c of t.nodo.data) {
      const suma = soloLetras(c).length;
      if (suma && faltan < suma) return [t.nodo, lugar + (despues ? c.length : 0)];
      faltan -= suma;
      lugar += c.length;
    }
    return [t.nodo, lugar];
  };
  const r = (raiz.ownerDocument ?? document).createRange();
  r.setStart(...punto(i, false));
  r.setEnd(...punto(i + buscado.length - 1, true));
  return r;
}

/** El borde de lo que se ve de una selección, que puede seguir en otra hoja. */
export function marcoDe(rects: Iterable<DOMRect>, ventana: Marco, dx = 0, dy = 0): Marco | null {
  const visibles = [...rects]
    .map((r) => ({
      left: r.left + dx,
      right: r.right + dx,
      top: r.top + dy,
      bottom: r.bottom + dy,
    }))
    .filter(
      (r) =>
        r.right - r.left > 0.5 &&
        r.right > ventana.left &&
        r.left < ventana.right &&
        r.bottom > ventana.top &&
        r.top < ventana.bottom,
    );
  if (!visibles.length) return null;
  return {
    left: Math.min(...visibles.map((r) => r.left)),
    right: Math.max(...visibles.map((r) => r.right)),
    top: Math.min(...visibles.map((r) => r.top)),
    bottom: Math.max(...visibles.map((r) => r.bottom)),
  };
}
