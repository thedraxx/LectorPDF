import { Estado, Libro, estadoDe } from '../datos/libro';

export interface Estante {
  /** Distingue un estante propio llamado "Leídos" del automático. */
  clave: string;
  nombre: string;
  libros: Libro[];
}

/** Es un estante propio, pero nadie quiere verlo primero. */
export const ABANDONADOS = 'Abandonados';

const NOMBRES: Record<Estado, string> = {
  leyendo: 'Leyendo',
  pendiente: 'Por leer',
  leido: 'Leídos',
};

/** Primero los estantes creados por la persona; el resto se ordena solo por estado. */
export function armarEstantes(libros: Libro[]): Estante[] {
  const propios = new Map<string, Libro[]>();
  const porEstado: Record<Estado, Libro[]> = { leyendo: [], pendiente: [], leido: [] };
  const prestados: Libro[] = [];
  for (const l of libros) {
    if (l.prestado) prestados.push(l);
    else if (l.estante) propios.set(l.estante, [...(propios.get(l.estante) ?? []), l]);
    else porEstado[estadoDe(l)].push(l);
  }
  const ordenados = [...propios]
    .sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }))
    .map(([nombre, l]) => ({ clave: `propio-${nombre}`, nombre, libros: l }));
  return [
    ...ordenados.filter((e) => e.nombre !== ABANDONADOS),
    ...(['leyendo', 'pendiente', 'leido'] as const)
      .map((e) => ({ clave: e as string, nombre: NOMBRES[e], libros: porEstado[e] }))
      .filter((e) => e.libros.length),
    ...ordenados.filter((e) => e.nombre === ABANDONADOS),
    ...(prestados.length ? [{ clave: 'prestados', nombre: 'Prestados', libros: prestados }] : []),
  ];
}

const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function buscar(libros: Libro[], texto: string): Libro[] {
  const palabras = plano(texto).split(/\s+/).filter(Boolean);
  return libros.filter((l) => {
    const datos = plano(`${l.titulo} ${l.autor}`);
    return palabras.every((p) => datos.includes(p));
  });
}
