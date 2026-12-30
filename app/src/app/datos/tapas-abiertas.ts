import {
  OPEN_LIBRARY,
  WIKIPEDIA,
  bajarTapa,
  comparable,
  limpiarBio,
  nombraA,
  nombreDerecho,
  pedir,
} from './autores';
import { Sinopsis } from './libro';

export interface DocTapa {
  key: string;
  title: string;
  author_name?: string[];
  author_alternative_name?: string[];
  cover_i?: number;
  editions?: { docs?: { title: string; cover_i?: number }[] };
}

interface Edicion {
  title?: string;
  covers?: number[];
}

/** Menos que esto es una miniatura: es mejor la del archivo. */
const ANCHO_MINIMO = 180;
const MAXIMO = 24;

/** Título sin subtítulo, serie ni aclaraciones: "It (Spanish Edition)" es "it". */
export const tituloCorto = (t: string) => {
  const corto = comparable(t.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/[:/=]/)[0]);
  return corto || comparable(t);
};

const nombres = (d: DocTapa) => [...(d.author_name ?? []), ...(d.author_alternative_name ?? [])];

/**
 * Tapas de los libros que coinciden en título y autor, de la más a la menos segura. Sin autor el
 * título solo no alcanza: hay muchos libros distintos que se llaman igual.
 */
export function elegirTapas(docs: DocTapa[], titulo: string, autor: string): number[] {
  const buscado = tituloCorto(titulo);
  const persona = nombreDerecho(autor);
  if (!buscado || !comparable(persona)) return [];
  const tapas = docs
    .filter((d) => nombres(d).some((n) => nombraA(persona, nombreDerecho(n))))
    .flatMap((d) => {
      const edicion = d.editions?.docs?.[0];
      return [
        // la de la edición está en el idioma del título; la de la obra puede ser de otro país
        edicion && tituloCorto(edicion.title) === buscado ? edicion.cover_i : undefined,
        tituloCorto(d.title) === buscado ? d.cover_i : undefined,
      ];
    });
  return unicas(tapas);
}

const unicas = (tapas: (number | undefined)[]) => [
  ...new Set(tapas.filter((t): t is number => !!t && t > 0)),
];

async function buscarDocs(titulo: string, autor: string): Promise<DocTapa[]> {
  const r = await pedir<{ docs?: DocTapa[] }>(OPEN_LIBRARY, {
    q: `${tituloCorto(titulo)} ${comparable(nombreDerecho(autor))}`,
    fields:
      'key,title,author_name,author_alternative_name,cover_i,editions,editions.title,editions.cover_i',
    lang: 'es',
    limit: '10',
  });
  return r.docs ?? [];
}

/** La tapa más grande entre las dos más seguras, o nada si ninguna sirve. */
export async function buscarTapa(titulo: string, autor: string): Promise<Blob | undefined> {
  if (!comparable(autor)) return undefined;
  const tapas = elegirTapas(await buscarDocs(titulo, autor), titulo, autor).slice(0, 2);
  const medidas = await Promise.all(
    tapas.map(async (t) => {
      const blob = await bajarTapa(t);
      return { blob, ancho: blob ? await anchoDe(blob) : 0 };
    }),
  );
  return medidas.filter((m) => m.ancho >= ANCHO_MINIMO).sort((a, b) => b.ancho - a.ancho)[0]?.blob;
}

async function anchoDe(blob: Blob): Promise<number> {
  try {
    const imagen = await createImageBitmap(blob);
    const { width } = imagen;
    imagen.close();
    return width;
  } catch {
    return 0;
  }
}

export interface DocIsbn {
  title: string;
  cover_i?: number;
  isbn?: string[];
  editions?: { docs?: { title: string; cover_i?: number; isbn?: string[] }[] };
}

/** La tapa de la edición exacta o, si no vino, la del mismo libro en otra edición. */
export function elegirPorIsbn(docs: DocIsbn[], isbns: string[]): Map<string, number> {
  const ediciones = docs.flatMap((d) => d.editions?.docs ?? []);
  return new Map(
    isbns.flatMap((isbn): [string, number][] => {
      const tapa =
        ediciones.find((e) => e.isbn?.includes(isbn) && e.cover_i)?.cover_i ??
        docs.find((d) => d.isbn?.includes(isbn) && d.cover_i)?.cover_i;
      return tapa && tapa > 0 ? [[isbn, tapa]] : [];
    }),
  );
}

/** Una sola consulta para varios libros: Open Library pide no hacerlas de a una. */
export async function tapasPorIsbn(isbns: string[]): Promise<Map<string, number>> {
  const r = await pedir<{ docs?: DocIsbn[] }>(OPEN_LIBRARY, {
    q: `isbn:(${isbns.join(' OR ')})`,
    fields: 'key,title,cover_i,isbn,editions,editions.title,editions.cover_i,editions.isbn',
    limit: '100',
  });
  return elegirPorIsbn(r.docs ?? [], isbns);
}

export async function bajarTapaUtil(tapa: number): Promise<Blob | undefined> {
  const blob = await bajarTapa(tapa);
  return blob && (await anchoDe(blob)) >= ANCHO_MINIMO ? blob : undefined;
}

/** Todas las tapas de las ediciones del libro, para elegir a mano. */
export async function listarTapas(titulo: string, autor: string): Promise<number[]> {
  const docs = await buscarDocs(titulo, autor);
  const seguras = elegirTapas(docs, titulo, autor);
  const obra = docs.find((d) => elegirTapas([d], titulo, autor).length)?.key;
  if (!obra) return seguras;
  const buscado = tituloCorto(titulo);
  const r = await pedir<{ entries?: Edicion[] }>(`https://openlibrary.org${obra}/editions.json`, {
    limit: '200',
  }).catch(() => ({ entries: [] as Edicion[] }));
  const otras = (r.entries ?? [])
    .filter((e) => e.title && tituloCorto(e.title) === buscado)
    .flatMap((e) => e.covers?.[0]);
  return unicas([...seguras, ...otras]).slice(0, MAXIMO);
}

const OBRA =
  /\b(novelas?|libros?|cuentos?|relatos?|antolog[ií]as?|ensayos?|poemas?|poemarios?|obra)\b/i;
const ADAPTACION =
  /\b(pel[ií]cula|miniserie|telenovela|serie de (?:televisi[oó]n|anime)|[aá]lbum|videojuego|canci[oó]n)\b/i;

/** El artículo es de este libro, y no de su película ni de otro con el mismo nombre. */
export function esDelLibro(
  articulo: { title: string; extract?: string },
  titulo: string,
  autor: string,
): boolean {
  const texto = articulo.extract ?? '';
  const inicio = texto.slice(0, 220);
  const libro = inicio.search(OBRA);
  const adaptacion = inicio.search(ADAPTACION);
  return (
    tituloCorto(articulo.title) === tituloCorto(titulo) &&
    comparable(autor) !== '' &&
    nombraA(nombreDerecho(autor), '', texto.slice(0, 300)) &&
    libro >= 0 &&
    (adaptacion < 0 || libro < adaptacion)
  );
}

/** Oraciones enteras del principio, hasta donde entra en una contraportada. */
export function resumir(texto: string, largo = 420): string {
  const parrafo = limpiarBio(texto).split('\n')[0];
  if (parrafo.length <= largo) return parrafo;
  const corte = [...parrafo.slice(0, largo).matchAll(/[.!?…](?=\s+\p{Lu})/gu)].at(-1)?.index;
  if (corte && corte > 100) return parrafo.slice(0, corte + 1);
  return parrafo.slice(0, largo).replace(/\s+\S*$/, '') + '…';
}

export async function buscarSinopsis(titulo: string, autor: string): Promise<Sinopsis | undefined> {
  if (!comparable(autor)) return undefined;
  const r = await pedir<{
    query?: { pages?: { title: string; index: number; extract?: string; canonicalurl?: string }[] };
  }>(WIKIPEDIA, {
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    prop: 'extracts|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exlimit: 'max',
    generator: 'search',
    gsrsearch: `${titulo} ${nombreDerecho(autor)}`,
    gsrlimit: '6',
    gsrnamespace: '0',
  });
  const a = (r.query?.pages ?? [])
    .sort((x, y) => x.index - y.index)
    .find((p) => esDelLibro(p, titulo, autor));
  if (!a) return undefined;
  return {
    texto: resumir(a.extract!),
    enlace: a.canonicalurl ?? `https://es.wikipedia.org/wiki/${encodeURIComponent(a.title)}`,
  };
}
