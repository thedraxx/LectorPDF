/**
 * Para seguir en el mismo punto al pasar de PDF a EPUB se guarda un pedazo de lo que se está
 * leyendo y se lo busca en el otro formato. Solo se comparan letras: los espacios, guiones de corte
 * y números de nota cambian entre los dos.
 */
const LARGO = 45;

export const soloLetras = (t: string): string =>
  (
    t
      .normalize('NFKC')
      .toLowerCase()
      .match(/\p{L}+/gu) ?? []
  ).join('');

/** Varios pedazos seguidos: el primero puede ser un encabezado o quedar partido entre dos hojas. */
export function fragmentosDe(texto: string): string[] | undefined {
  const letras = soloLetras(texto.slice(0, 1500));
  const partes = [0, 1, 2, 3, 4].map((i) => letras.slice(i * LARGO, (i + 1) * LARGO));
  const utiles = partes.filter((p) => p.length === LARGO);
  return utiles.length ? utiles : undefined;
}

/** Páginas ordenadas por cercanía a la estimada: 5, 6, 4, 7, 3… */
export function* desdeElCentro(centro: number, total: number): Generator<number> {
  for (let d = 0; d < total; d++) {
    if (centro + d <= total) yield centro + d;
    if (d && centro - d >= 1) yield centro - d;
  }
}

/** Dónde aparece un pedazo dentro de un documento, como nodo de texto y posición. */
export function buscarEnDocumento(raiz: Node, fragmento: string): { nodo: Text; inicio: number }[] {
  const doc = raiz.ownerDocument ?? (raiz as Document);
  const recorrido = doc.createTreeWalker(raiz, 4 /* NodeFilter.SHOW_TEXT */);
  let letras = '';
  const tramos: { nodo: Text; desde: number }[] = [];
  for (let n = recorrido.nextNode(); n; n = recorrido.nextNode()) {
    tramos.push({ nodo: n as Text, desde: letras.length });
    letras += soloLetras(n.nodeValue ?? '');
  }
  const salida: { nodo: Text; inicio: number }[] = [];
  for (let i = letras.indexOf(fragmento); i >= 0; i = letras.indexOf(fragmento, i + 1)) {
    const t = tramos.filter((x) => x.desde <= i).at(-1)!;
    // vuelve de "letra número n" a la posición en el texto original
    let faltan = i - t.desde;
    let inicio = 0;
    for (const c of t.nodo.data) {
      const suma = soloLetras(c).length;
      if (suma && faltan < suma) break;
      faltan -= suma;
      inicio += c.length;
    }
    salida.push({ nodo: t.nodo, inicio });
  }
  return salida;
}
