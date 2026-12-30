import { comparable, nombreDerecho } from '../datos/autores';
import { Estado, Libro, estadoDe } from '../datos/libro';
import { rango } from '../datos/sagas';

export interface Estante {
  /** Distingue un estante propio llamado "Leídos" del automático. */
  clave: string;
  nombre: string;
  /** Lo creó la persona: se puede renombrar y recibe cualquier libro. */
  propio?: boolean;
  libros: Libro[];
}

/** Es un estante propio, pero nadie quiere verlo primero. */
export const ABANDONADOS = 'Abandonados';
export const PRESTADOS = 'prestados';

const NOMBRES: Record<Estado, string> = {
  leyendo: 'Leyendo',
  pendiente: 'Por leer',
  leido: 'Leídos',
};

export const clavePropia = (nombre: string) => `propio-${nombre}`;

/** El estante en el que va un libro ahora mismo. */
export const claveDelEstante = (l: Libro) =>
  l.prestado ? PRESTADOS : l.estante ? clavePropia(l.estante) : estadoDe(l);

/** Un estante automático solo recibe a los libros que ya le tocan. */
export function recibe(clave: string, l: Libro): boolean {
  if (l.prestado || clave === PRESTADOS) return !!l.prestado && clave === PRESTADOS;
  return clave.startsWith('propio-') || clave === estadoDe(l);
}

/** Los acomodados a mano, en su lugar. Los que llegaron después van adelante, a la vista. */
function acomodar(clave: string, libros: Libro[]): Libro[] {
  const lugar = (l: Libro) => (l.orden?.en === clave ? l.orden.n : -1);
  return libros
    .map((l, i) => ({ l, i, n: lugar(l) }))
    .sort((a, b) => a.n - b.n || a.i - b.i)
    .map((x) => x.l);
}

/**
 * Primero los estantes creados por la persona; el resto se ordena solo por estado. Si se eligió
 * otro orden de estantes, vale ese, y los nuevos quedan al final.
 */
export function armarEstantes(libros: Libro[], orden: readonly string[] = []): Estante[] {
  const grupos = new Map<string, Libro[]>();
  for (const l of libros) {
    const clave = claveDelEstante(l);
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(l);
    else grupos.set(clave, [l]);
  }
  const propios = [...new Set(libros.flatMap((l) => (l.prestado ? [] : (l.estante ?? []))))]
    .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
    .map((nombre) => ({ clave: clavePropia(nombre), nombre, propio: true }));
  const estantes: Omit<Estante, 'libros'>[] = [
    ...propios.filter((e) => e.nombre !== ABANDONADOS),
    ...(['leyendo', 'pendiente', 'leido'] as const).map((e) => ({ clave: e, nombre: NOMBRES[e] })),
    ...propios.filter((e) => e.nombre === ABANDONADOS),
    { clave: PRESTADOS, nombre: 'Prestados' },
  ];
  const puesto = (clave: string) => {
    const i = orden.indexOf(clave);
    return i < 0 ? orden.length : i;
  };
  return estantes
    .filter((e) => grupos.has(e.clave))
    .map((e) => ({ ...e, libros: acomodar(e.clave, grupos.get(e.clave)!) }))
    .sort((a, b) => puesto(a.clave) - puesto(b.clave));
}

export const CRITERIOS = {
  recientes: 'Recientes primero',
  titulo: 'Título',
  autor: 'Autor y saga',
  puntaje: 'Puntaje',
  color: 'Color',
} as const;
export type Criterio = keyof typeof CRITERIOS;

const porTexto = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

/** "Gabriel García Márquez" no dice cuál es el apellido: se usa la última palabra. */
const apellido = (l: Libro) => comparable(nombreDerecho(l.autor)).split(' ').at(-1) || '\uffff';

/** Los grises al final; los demás, como en un arcoíris. */
export function tono(color: string | undefined): number {
  const n = parseInt((color ?? '').slice(1), 16);
  if (!/^#[0-9a-f]{6}$/i.test(color ?? '')) return 1000;
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255];
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (max - min < 28) return 500 + (255 - max);
  const h =
    max === r
      ? (g - b) / (max - min)
      : max === g
        ? 2 + (b - r) / (max - min)
        : 4 + (r - g) / (max - min);
  return (h * 60 + 360) % 360;
}

export function ordenarPor(libros: Libro[], criterio: Criterio): Libro[] {
  const numero = (l: Libro) => (l.saga ? rango(l.saga.numero)[0] : 0);
  const comparar: Record<Criterio, (a: Libro, b: Libro) => number> = {
    recientes: () => 0,
    titulo: (a, b) => porTexto(a.titulo, b.titulo),
    autor: (a, b) =>
      porTexto(apellido(a), apellido(b)) ||
      porTexto(comparable(nombreDerecho(a.autor)), comparable(nombreDerecho(b.autor))) ||
      porTexto(a.saga?.nombre ?? '', b.saga?.nombre ?? '') ||
      numero(a) - numero(b) ||
      porTexto(a.titulo, b.titulo),
    puntaje: (a, b) => (b.puntaje ?? 0) - (a.puntaje ?? 0),
    color: (a, b) => tono(a.colorLomo ?? a.color) - tono(b.colorLomo ?? b.color),
  };
  return [...libros].sort(comparar[criterio]);
}

const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function buscar(libros: Libro[], texto: string): Libro[] {
  const palabras = plano(texto).split(/\s+/).filter(Boolean);
  return libros.filter((l) => {
    const datos = plano(`${l.titulo} ${l.autor}`);
    return palabras.every((p) => datos.includes(p));
  });
}
