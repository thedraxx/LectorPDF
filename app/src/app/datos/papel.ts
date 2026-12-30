import { Estado, Libro, Saga } from './libro';
import { Marca, sumarMarca } from './ritmo';

export interface DatosPapel {
  titulo: string;
  autor: string;
  paginas?: number;
  estado: Estado;
  tapa?: Blob;
  isbn?: string;
  saga?: Saga;
}

/** Sin tapa todos los libros se verían iguales: cada uno recibe un color según su huella. */
const COLORES = [
  '#8c2f39',
  '#1f5c57',
  '#2d4a7c',
  '#b5652b',
  '#5a3a63',
  '#3f6b3a',
  '#a83e5b',
  '#51606e',
];

/** Un número de páginas razonable, o nada si lo escrito no sirve. */
export function leerPaginas(texto: string): number | undefined {
  const n = Number(texto.trim());
  return Number.isInteger(n) && n > 0 && n < 100_000 ? n : undefined;
}

export function crearPapel(d: DatosPapel, ahora = Date.now()): Libro {
  const id = crypto.randomUUID().replaceAll('-', '');
  return {
    id,
    formato: 'papel',
    titulo: d.titulo.trim(),
    autor: d.autor.trim(),
    paginas: d.paginas,
    ...(d.tapa && { tapa: d.tapa }),
    ...(d.isbn && { isbn: d.isbn }),
    ...(d.saga && { saga: d.saga }),
    color: COLORES[parseInt(id.slice(0, 4), 16) % COLORES.length],
    agregado: ahora,
    avance: 0,
    ...(d.estado !== 'pendiente' && { abierto: ahora }),
    ...(d.estado === 'leido' && { terminado: ahora }),
  };
}

/** Cambios al anotar por qué página va. Sin el total se guarda la página, pero no hay porcentaje. */
export function anotarPagina(
  pagina: number,
  paginas: number | undefined,
  anotadas?: Marca[],
  ahora = Date.now(),
): Partial<Libro> {
  const p = paginas ? Math.min(pagina, paginas) : pagina;
  return {
    posicion: String(p),
    anotadas: sumarMarca(anotadas, ahora, p),
    avance: paginas ? p / paginas : 0,
    lugar: paginas ? `Página ${p} de ${paginas}` : `Página ${p}`,
  };
}

/** Cambios al corregir la cantidad de páginas: el avance se vuelve a calcular. */
export function cambiarPaginas(l: Libro, paginas: number | undefined): Partial<Libro> {
  return {
    paginas,
    ...(l.posicion && { ...anotarPagina(Number(l.posicion), paginas), anotadas: l.anotadas }),
  };
}
