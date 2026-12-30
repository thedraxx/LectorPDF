import { DocOpenLibrary, OPEN_LIBRARY, conMayuscula, pedir } from './autores';
import { separarSaga } from './goodreads';
import { Saga } from './libro';

export interface LibroPorIsbn {
  titulo: string;
  autor: string;
  saga?: Saga;
  paginas?: number;
  /** Número de tapa en Open Library. */
  tapa?: number;
}

const suma = (cifras: number[], peso: (i: number) => number) =>
  cifras.reduce((a, c, i) => a + c * peso(i), 0);

const control13 = (doce: number[]) => (10 - (suma(doce, (i) => (i % 2 ? 3 : 1)) % 10)) % 10;

/** Un ISBN válido, siempre de 13 cifras. Los de 10, de libros viejos, se convierten. */
export function leerIsbn(texto: string): string | undefined {
  const t = texto.replace(/[\s-]/g, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(t)) {
    const cifras = [...t].map(Number);
    return control13(cifras.slice(0, 12)) === cifras[12] ? t : undefined;
  }
  if (/^\d{9}[\dX]$/.test(t)) {
    const cifras = [...t].map((c) => (c === 'X' ? 10 : Number(c)));
    if (suma(cifras, (i) => 10 - i) % 11) return undefined;
    const doce = [9, 7, 8, ...cifras.slice(0, 9)];
    return doce.join('') + control13(doce);
  }
  return undefined;
}

const latino = (t: string) => /^[\p{Script=Latin}\p{P}\p{Zs}\p{M}]+$/u.test(t);

export interface DocPorIsbn extends DocOpenLibrary {
  author_alternative_name?: string[];
}

/** Título sin restos de catálogo: "FICCIONES", "Rayuela / Hopscotch", "Emma. - 4. edición". */
export function ordenarTitulo(crudo: string): { titulo: string; saga?: Saga } {
  const { titulo, saga } = separarSaga(crudo);
  const limpio =
    titulo
      .replace(/\s*\([^)]*\)/g, '')
      .split(/\s*[/=]|\s+-\s+\d/)[0]
      .trim()
      .replace(/[.,;:]+$/, '') || titulo;
  const gritado = limpio.length > 3 && limpio === limpio.toUpperCase();
  return { titulo: gritado ? conMayuscula(limpio.toLowerCase()) : limpio, saga };
}

export function leerPorIsbn(doc: DocPorIsbn, paginas?: unknown): LibroPorIsbn {
  const edicion = doc.editions?.docs?.[0];
  const autor = doc.author_name?.[0] ?? '';
  return {
    ...ordenarTitulo(edicion?.title ?? doc.title),
    // un autor guardado como "太宰 治" se muestra con letras latinas si se conocen
    autor: latino(autor) ? autor : (doc.author_alternative_name?.find(latino) ?? autor),
    paginas: Number.isInteger(paginas) && (paginas as number) > 0 ? (paginas as number) : undefined,
    tapa: [edicion?.cover_i, doc.cover_i].find((t) => t && t > 0),
  };
}

export async function buscarPorIsbn(isbn: string): Promise<LibroPorIsbn | null> {
  const [r, edicion] = await Promise.all([
    pedir<{ docs?: DocPorIsbn[] }>(OPEN_LIBRARY, {
      q: `isbn:${isbn}`,
      fields:
        'key,title,author_name,author_alternative_name,cover_i,editions,editions.title,editions.cover_i',
      limit: '1',
    }),
    // las páginas dependen de la edición y solo están acá; si falla, se completan a mano
    pedir<{ number_of_pages?: number }>(`https://openlibrary.org/isbn/${isbn}.json`, {}).catch(
      () => undefined,
    ),
  ]);
  const doc = r.docs?.[0];
  return doc ? leerPorIsbn(doc, edicion?.number_of_pages) : null;
}
