import { Libro } from './libro';

export interface Obra {
  clave: string;
  titulo: string;
  /** Número de tapa en Open Library. */
  tapa?: number;
}

export interface Parecido {
  nombre: string;
  /** Título del artículo: distingue a "Joe Hill (escritor)" del cantante. */
  articulo: string;
  foto?: string;
}

export interface FichaAutor {
  nombre: string;
  articulo: string;
  bio: string;
  enlace: string;
  foto?: string;
  /** Página con el autor y la licencia de la foto. */
  creditoFoto?: string;
  pais?: string;
  nacio?: Fecha;
  murio?: Fecha;
  generos: string[];
}

export interface Autor {
  ficha: FichaAutor | null;
  parecidos: Parecido[];
  obras: Obra[];
  consultado: number;
}

/** Año negativo: antes de Cristo. Sin `dia` se conoce solo el año. */
export interface Fecha {
  anio: number;
  mes?: number;
  dia?: number;
}

interface Articulo {
  title: string;
  index: number;
  extract?: string;
  canonicalurl?: string;
  thumbnail?: { source: string };
  pageimage?: string;
  pageprops?: { wikibase_item?: string };
}

interface Declaracion {
  rank: 'preferred' | 'normal' | 'deprecated';
  mainsnak: { datavalue?: { value: { id?: string; time?: string; precision?: number } } };
}

export type Declaraciones = Record<string, Declaracion[]>;
type Entidades = Record<
  string,
  { claims?: Declaraciones; labels?: Record<string, { value: string }> }
>;

export const WIKIPEDIA = 'https://es.wikipedia.org/w/api.php';
const WIKIDATA = 'https://www.wikidata.org/w/api.php';
export const OPEN_LIBRARY = 'https://openlibrary.org/search.json';

/** Oficios de Wikidata: escritor, novelista, cuentista, poeta, dramaturgo, ensayista y similares. */
const ESCRITORES = new Set([
  'Q36180',
  'Q6625963',
  'Q15949613',
  'Q49757',
  'Q214917',
  'Q482980',
  'Q18844224',
  'Q4853732',
  'Q11774202',
]);
/** Quien escribió un libro también puede ser filósofo, historiador, periodista o científico. */
const OTROS_AUTORES = new Set(['Q4964182', 'Q201788', 'Q1930187', 'Q901', 'Q1622272', 'Q28389']);
const HUMANO = 'Q5';

const sinParentesis = (t: string) => t.replace(/\s*\([^)]*\)$/, '');

/** "García Márquez, Gabriel" pasa a "Gabriel García Márquez". */
export function nombreDerecho(nombre: string): string {
  const partes = nombre.split(',').map((p) => p.trim());
  return partes.length === 2 && partes[0] && partes[1] ? `${partes[1]} ${partes[0]}` : nombre;
}

/** Para comparar nombres y títulos sin que importen tildes, mayúsculas ni signos. */
export function comparable(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export const mismoAutor = (a: string, b: string) =>
  comparable(nombreDerecho(a)) === comparable(nombreDerecho(b));

/** Valores vigentes de una propiedad: los preferidos o, si no hay, los normales. */
function valores(d: Declaraciones | undefined, propiedad: string) {
  const todas = d?.[propiedad] ?? [];
  const preferidas = todas.filter((x) => x.rank === 'preferred');
  return (preferidas.length ? preferidas : todas.filter((x) => x.rank === 'normal')).flatMap(
    (x) => x.mainsnak.datavalue?.value ?? [],
  );
}
const ids = (d: Declaraciones | undefined, p: string) => valores(d, p).flatMap((v) => v.id ?? []);
const oficios = (d: Declaraciones | undefined) =>
  // los oficios preferidos pueden no incluir el de escritor: se miran todos
  (d?.['P106'] ?? []).flatMap((x) => x.mainsnak.datavalue?.value.id ?? []);

export function esEscritor(d: Declaraciones | undefined, amplio = false): boolean {
  return (
    ids(d, 'P31').includes(HUMANO) &&
    oficios(d).some((o) => ESCRITORES.has(o) || (amplio && OTROS_AUTORES.has(o)))
  );
}

/** Todas las palabras del nombre tienen que estar en el título o al principio del artículo. */
export function nombraA(nombre: string, titulo: string, texto = ''): boolean {
  const hay = new Set(comparable(`${titulo} ${texto.slice(0, 300)}`).split(' '));
  const palabras = comparable(nombre)
    .split(' ')
    .filter((p) => p.length > 1);
  return palabras.length > 0 && palabras.every((p) => hay.has(p));
}

export function leerFecha(d: Declaraciones | undefined, propiedad: string): Fecha | undefined {
  const v = valores(d, propiedad)[0];
  const m = v?.time?.match(/^([+-]\d+)-(\d\d)-(\d\d)/);
  // 9 es precisión de año; con menos solo se sabe la década o el siglo
  if (!m || (v!.precision ?? 0) < 9) return undefined;
  const fecha: Fecha = { anio: Number(m[1]) };
  return v!.precision! >= 11 ? { ...fecha, mes: Number(m[2]), dia: Number(m[3]) } : fecha;
}

const verAnio = (f: Fecha) => (f.anio < 0 ? `${-f.anio} a. C.` : String(f.anio));

/** "79 años", "1909 a 1948" o "Nació en 1947". */
export function epoca(nacio?: Fecha, murio?: Fecha, hoy = new Date()): string {
  if (nacio && murio) return `${verAnio(nacio)} a ${verAnio(murio)}`;
  if (murio) return `Murió en ${verAnio(murio)}`;
  if (!nacio) return '';
  if (!nacio.mes || !nacio.dia) return `Nació en ${verAnio(nacio)}`;
  const cumplio =
    hoy.getMonth() + 1 > nacio.mes ||
    (hoy.getMonth() + 1 === nacio.mes && hoy.getDate() >= nacio.dia);
  const edad = hoy.getFullYear() - nacio.anio - (cumplio ? 0 : 1);
  // sin fecha de muerte registrada, una edad imposible es un dato que falta
  return edad > 110 ? `Nació en ${verAnio(nacio)}` : `${edad} años`;
}

/** Saca la pronunciación y los restos de plantillas que deja el texto de Wikipedia. */
export function limpiarBio(texto: string): string {
  return texto
    .replace(/[\u200b\ufeff]+/g, ' ')
    .replace(/\s*\((?:pronunciación|pronunciado|AFI)[^)]*\)/gi, '')
    .replace(/\?,\s*/g, ', ')
    .replace(/\?\)/g, ')')
    .replace(/\(\s*[,;]\s*/g, '(')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

export async function pedir<T>(base: string, datos: Record<string, string>): Promise<T> {
  const r = await fetch(`${base}?${new URLSearchParams(datos)}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`${base}: ${r.status}`);
  return (await r.json()) as T;
}

async function articulos(datos: Record<string, string>): Promise<Articulo[]> {
  const r = await pedir<{ query?: { pages?: Articulo[] } }>(WIKIPEDIA, {
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    ppprop: 'wikibase_item',
    pilicense: 'free',
    piprop: 'thumbnail|name',
    pilimit: 'max',
    ...datos,
  });
  return (r.query?.pages ?? []).sort((a, b) => a.index - b.index);
}

async function entidades(claves: string[], props: string): Promise<Entidades> {
  if (!claves.length) return {};
  const r = await pedir<{ entities?: Entidades }>(WIKIDATA, {
    action: 'wbgetentities',
    format: 'json',
    origin: '*',
    ids: claves.slice(0, 50).join('|'),
    props,
    languages: 'es',
    languagefallback: '1',
  });
  return r.entities ?? {};
}

const claveDe = (a: Articulo) => a.pageprops?.wikibase_item ?? '';

export async function buscarFicha(nombre: string, articulo?: string): Promise<FichaAutor | null> {
  const derecho = nombreDerecho(nombre);
  const candidatos = await articulos({
    prop: 'extracts|pageimages|pageprops|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exlimit: 'max',
    pithumbsize: '500',
    ...(articulo
      ? { titles: articulo, redirects: '1' }
      : { generator: 'search', gsrsearch: derecho, gsrlimit: '6', gsrnamespace: '0' }),
  });
  const datos = await entidades(candidatos.map(claveDe).filter(Boolean), 'claims');
  const a = candidatos.find(
    (c) =>
      esEscritor(datos[claveDe(c)]?.claims, true) &&
      (articulo || nombraA(derecho, c.title, c.extract)),
  );
  if (!a) return null;
  const d = datos[claveDe(a)].claims;
  const pais = ids(d, 'P27')[0];
  const generos = ids(d, 'P136').slice(0, 5);
  const nombres = await entidades([...(pais ? [pais] : []), ...generos], 'labels');
  const ver = (id: string) => nombres[id]?.labels?.['es']?.value ?? '';
  return {
    nombre: sinParentesis(a.title),
    articulo: a.title,
    bio: limpiarBio(a.extract ?? ''),
    enlace: a.canonicalurl ?? `https://es.wikipedia.org/wiki/${encodeURIComponent(a.title)}`,
    foto: a.thumbnail?.source,
    creditoFoto:
      a.thumbnail && a.pageimage
        ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(a.pageimage)}`
        : undefined,
    pais: pais && ver(pais),
    nacio: leerFecha(d, 'P569'),
    murio: leerFecha(d, 'P570'),
    generos: generos.map(ver).filter(Boolean).map(conMayuscula),
  };
}

export const conMayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Wikipedia ordena los artículos por parecido; de esos quedan solo los escritores. */
export async function buscarParecidos(articulo: string): Promise<Parecido[]> {
  const vecinos = await articulos({
    prop: 'pageimages|pageprops',
    pithumbsize: '250',
    generator: 'search',
    gsrsearch: `morelike:${articulo}`,
    gsrlimit: '40',
    gsrnamespace: '0',
  });
  const datos = await entidades(vecinos.map(claveDe).filter(Boolean), 'claims');
  return vecinos
    .filter((v) => v.title !== articulo && esEscritor(datos[claveDe(v)]?.claims))
    .slice(0, 10)
    .map((v) => ({
      nombre: sinParentesis(v.title),
      articulo: v.title,
      foto: v.thumbnail?.source,
    }));
}

export interface DocOpenLibrary {
  key: string;
  title: string;
  author_key?: string[];
  author_name?: string[];
  cover_i?: number;
  editions?: { docs?: { title: string; language?: string[]; cover_i?: number }[] };
}

/**
 * Deja una entrada por libro, con el título de la edición en español si está. No usa el año: en Open
 * Library suele estar mal.
 */
export function leerObras(docs: DocOpenLibrary[], nombre: string, claves: string[] = []): Obra[] {
  const vistos = new Map<string, Obra>();
  return docs.flatMap((d) => {
    // en las antologías el autor aparece, pero no primero
    const suyo =
      claves.includes(d.author_key?.[0] ?? '') || nombraA(nombre, d.author_name?.[0] ?? '');
    if (!suyo) return [];
    const edicion = d.editions?.docs?.[0];
    const enEspanol = edicion?.language?.includes('spa') ? edicion : undefined;
    let titulo = (enEspanol?.title ?? d.title)
      .replace(/\s*\([^)]*\)/g, '')
      .split(/\s*[/=]/)[0]
      .trim()
      .replace(/\.$/, '');
    if (titulo === titulo.toUpperCase()) titulo = conMayuscula(titulo.toLowerCase());
    const clave = comparable(titulo);
    const tapa = enEspanol?.cover_i ?? d.cover_i;
    const obra: Obra = { clave: d.key, titulo, tapa: tapa && tapa > 0 ? tapa : undefined };
    const repetida = vistos.get(clave);
    if (repetida) repetida.tapa ??= obra.tapa;
    if (!clave || repetida) return [];
    vistos.set(clave, obra);
    return [obra];
  });
}

interface PersonaOpenLibrary {
  key: string;
  name: string;
  alternate_names?: string[];
  work_count?: number;
}

/** Un autor puede tener varias fichas, y la principal puede estar en su alfabeto: "太宰 治". */
export function elegirClaves(personas: PersonaOpenLibrary[], nombre: string): string[] {
  const buscado = comparable(nombre).split(' ').sort().join(' ');
  return personas
    .filter((p) =>
      [p.name, ...(p.alternate_names ?? [])].some(
        (n) => comparable(n).split(' ').sort().join(' ') === buscado,
      ),
    )
    .sort((a, b) => (b.work_count ?? 0) - (a.work_count ?? 0))
    .slice(0, 4)
    .map((p) => p.key);
}

export async function buscarObras(nombre: string): Promise<Obra[]> {
  const derecho = nombreDerecho(nombre).replaceAll('"', '');
  const { docs: personas = [] } = await pedir<{ docs?: PersonaOpenLibrary[] }>(
    'https://openlibrary.org/search/authors.json',
    { q: derecho, limit: '20' },
  );
  const claves = elegirClaves(personas, derecho);
  const quien = [...claves.map((c) => `author_key:${c}`), `author:"${derecho}"`].join(' OR ');
  const r = await pedir<{ docs?: DocOpenLibrary[] }>(OPEN_LIBRARY, {
    q: `(${quien}) AND language:spa`,
    fields:
      'key,title,author_key,author_name,cover_i,editions,editions.title,editions.language,editions.cover_i',
    lang: 'es',
    sort: 'editions',
    limit: '60',
  });
  return leerObras(r.docs ?? [], derecho, claves).slice(0, 24);
}

export const urlDeTapa = (tapa: number, tamano: 'M' | 'L') =>
  `https://covers.openlibrary.org/b/id/${tapa}-${tamano}.jpg?default=false`;

/** La tapa para guardar en la biblioteca, o nada si no se pudo bajar. */
export async function bajarTapa(tapa: number | undefined): Promise<Blob | undefined> {
  if (!tapa) return undefined;
  try {
    const r = await fetch(urlDeTapa(tapa, 'L'), { signal: AbortSignal.timeout(15_000) });
    const blob = await r.blob();
    return r.ok && blob.type.startsWith('image/') ? blob : undefined;
  } catch {
    return undefined;
  }
}

export const mismoTitulo = (l: Libro, o: Obra) => comparable(l.titulo) === comparable(o.titulo);
