import { comparable, nombreDerecho } from './autores';
import { Estado, Libro, Saga, estadoDe } from './libro';
import { crearPapel } from './papel';

/** Una fila del archivo, ya interpretada. */
export interface LibroGoodreads {
  goodreads: string;
  titulo: string;
  autor: string;
  saga?: Saga;
  isbn?: string;
  paginas?: number;
  puntaje?: number;
  estado: Estado;
  /** Estante propio que reemplaza a los tres de siempre, como "abandonados". */
  estante?: string;
  /** Los demás estantes, que en Goodreads funcionan como etiquetas. */
  etiquetas: string[];
  agregado?: number;
  leido?: number;
}

export interface PlanImportacion {
  nuevos: LibroGoodreads[];
  /** Libros que ya estaban y a los que se les suma un dato que no tenían. */
  completar: { id: string; cambios: Partial<Libro> }[];
  iguales: number;
}

/** El archivo no es una exportación de Goodreads. */
export class ErrorGoodreads extends Error {}

/** Respeta comillas, saltos de línea dentro de una reseña y los dos separadores de Excel. */
export function leerCsv(texto: string): string[][] {
  const limpio = texto.replace(/^\ufeff/, '');
  const primera = limpio.slice(0, limpio.search(/[\r\n]|$/));
  const separador = primera.split(';').length > primera.split(',').length ? ';' : ',';
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let citado = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (citado) {
      if (c !== '"') campo += c;
      else if (limpio[i + 1] === '"') campo += limpio[++i];
      else citado = false;
    } else if (c === '"') citado = true;
    else if (c === separador) {
      fila.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i++;
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = '';
    } else campo += c;
  }
  if (campo || fila.length) filas.push([...fila, campo]);
  return filas.filter((f) => f.some((x) => x.trim()));
}

/** Goodreads usa UTF-8, pero al guardar con Excel en Windows el archivo puede cambiar. */
export function decodificar(datos: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(datos);
  } catch {
    return new TextDecoder('windows-1252').decode(datos);
  }
}

/** "El último deseo (The Witcher, #1)" se separa en título y saga. */
export function separarSaga(titulo: string): { titulo: string; saga?: Saga } {
  // con dos sagas, "(Mundodisco, #8; Guardia, #1)", vale la primera
  const m = titulo.match(
    /^(.+?)\s*\(([^()]+?),?\s+#(\d+(?:\.\d+)?(?:\s*[-–]\s*\d+)?)\b[^()]*\)\s*$/,
  );
  if (!m) return { titulo: titulo.trim() };
  return { titulo: m[1].trim(), saga: { nombre: m[2].trim(), numero: m[3].replace(/\s/g, '') } };
}

/** Al mediodía, para que ningún huso horario la corra de día. Acepta el formato que deja Excel. */
export function leerDia(texto: string): number | undefined {
  const iso = texto.trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  const local = texto.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const [a, m, d] = iso
    ? iso.slice(1).map(Number)
    : local
      ? local.slice(1).map(Number).reverse()
      : [];
  if (!a || a < 1000) return undefined;
  const fecha = new Date(a, m - 1, d, 12);
  const valida = fecha.getMonth() === m - 1 && fecha.getDate() === d;
  return valida && fecha.getTime() < Date.now() + 86_400_000 ? fecha.getTime() : undefined;
}

const ESTADOS: Record<string, Estado> = {
  read: 'leido',
  'currently-reading': 'leyendo',
  'to-read': 'pendiente',
};

/** "ciencia-ficcion" pasa a "Ciencia ficcion". */
function nombreDeEstante(clave: string): string {
  if (/^(did-not-finish|dnf|abandoned)$/i.test(clave)) return 'Abandonados';
  const t = clave.replace(/[-_]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function leerGoodreads(texto: string): LibroGoodreads[] {
  const [cabecera = [], ...filas] = leerCsv(texto);
  const columnas = new Map(cabecera.map((c, i) => [c.trim().toLowerCase(), i]));
  if (!['title', 'author', 'exclusive shelf'].every((c) => columnas.has(c))) {
    throw new ErrorGoodreads(
      'Ese archivo no es el que exporta Goodreads. Se llama “goodreads_library_export.csv”.',
    );
  }
  return filas.flatMap((fila) => {
    const ver = (columna: string) => (fila[columnas.get(columna) ?? -1] ?? '').trim();
    const { titulo, saga } = separarSaga(ver('title').replace(/\s+/g, ' '));
    if (!titulo) return [];
    const exclusivo = ver('exclusive shelf');
    const paginas = Number(ver('number of pages'));
    const puntaje = Number(ver('my rating'));
    const isbn = [ver('isbn13'), ver('isbn')]
      .map((x) => x.replace(/[^0-9Xx]/g, '').toUpperCase())
      .find((x) => /^(\d{13}|\d{9}[\dX])$/.test(x));
    return [
      {
        goodreads: ver('book id'),
        titulo,
        autor: ver('author').replace(/\s+/g, ' '),
        saga,
        isbn,
        paginas: Number.isInteger(paginas) && paginas > 0 ? paginas : undefined,
        puntaje: puntaje >= 1 && puntaje <= 5 ? Math.round(puntaje) : undefined,
        estado: ESTADOS[exclusivo] ?? 'pendiente',
        estante: exclusivo && !ESTADOS[exclusivo] ? nombreDeEstante(exclusivo) : undefined,
        etiquetas: ver('bookshelves')
          .split(',')
          .map((x) => x.trim())
          .filter((x) => x && x !== exclusivo && !ESTADOS[x])
          .map(nombreDeEstante),
        agregado: leerDia(ver('date added')),
        leido: leerDia(ver('date read')),
      },
    ];
  });
}

const claveLibro = (titulo: string, autor: string) =>
  `${comparable(titulo)}|${comparable(nombreDerecho(autor))}`;

/** Decide qué entra, qué se completa y qué ya estaba. No pisa nada de lo que hay. */
export function planear(filas: LibroGoodreads[], libros: Libro[]): PlanImportacion {
  const importados = new Set(libros.flatMap((l) => l.goodreads ?? []));
  const porTitulo = new Map(libros.map((l) => [claveLibro(l.titulo, l.autor), l]));
  const plan: PlanImportacion = { nuevos: [], completar: [], iguales: 0 };
  for (const g of filas) {
    if (g.goodreads && importados.has(g.goodreads)) {
      plan.iguales++;
      continue;
    }
    if (g.goodreads) importados.add(g.goodreads);
    const mio = porTitulo.get(claveLibro(g.titulo, g.autor));
    if (!mio) {
      plan.nuevos.push(g);
      continue;
    }
    const cambios: Partial<Libro> = {
      ...(!mio.puntaje && g.puntaje && { puntaje: g.puntaje }),
      ...(!mio.saga && g.saga && { saga: g.saga }),
      ...(g.estado === 'leido' && estadoDe(mio) === 'pendiente' && marcaDeLeido(g.leido)),
    };
    if (Object.keys(cambios).length) plan.completar.push({ id: mio.id, cambios });
    else plan.iguales++;
  }
  return plan;
}

const marcaDeLeido = (cuando?: number): Partial<Libro> =>
  cuando ? { terminado: cuando } : { leidoSinFecha: true };

/** Cuántos libros tiene cada etiqueta, de la más usada a la menos usada. */
export function contarEtiquetas(filas: LibroGoodreads[]): Map<string, number> {
  const cuenta = new Map<string, number>();
  for (const e of filas.flatMap((g) => g.etiquetas)) cuenta.set(e, (cuenta.get(e) ?? 0) + 1);
  return new Map([...cuenta].sort((a, b) => b[1] - a[1]));
}

/**
 * Acá un libro va en un solo estante. Si se usan las etiquetas de Goodreads, va en la que reúne
 * más libros, para no terminar con muchos estantes de uno.
 */
export function crearLibros(
  filas: LibroGoodreads[],
  conEtiquetas: boolean,
  ahora = Date.now(),
): Libro[] {
  const orden = [...contarEtiquetas(filas).keys()];
  return filas.map((g) => {
    const agregado = g.agregado ?? ahora;
    const etiqueta = conEtiquetas ? orden.find((e) => g.etiquetas.includes(e)) : undefined;
    const libro = crearPapel({ ...g, estado: 'pendiente' }, agregado);
    return {
      ...libro,
      ...(g.goodreads && { goodreads: g.goodreads }),
      ...(g.saga && { saga: g.saga }),
      ...(g.isbn && { isbn: g.isbn }),
      ...(g.puntaje && { puntaje: g.puntaje }),
      ...((g.estante ?? etiqueta) && { estante: g.estante ?? etiqueta }),
      ...(g.estado !== 'pendiente' && { abierto: g.leido ?? agregado }),
      ...(g.estado === 'leido' && marcaDeLeido(g.leido)),
    };
  });
}
