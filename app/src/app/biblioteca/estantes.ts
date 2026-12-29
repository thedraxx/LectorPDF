import { Estado, Libro, estadoDe } from '../datos/libro';

export interface Estante {
  nombre: string;
  libros: Libro[];
}

const NOMBRES: Record<Estado, string> = {
  leyendo: 'Leyendo',
  pendiente: 'Por leer',
  leido: 'Leídos',
};

/** Primero los estantes creados por la persona; el resto se ordena solo por estado. */
export function armarEstantes(libros: Libro[]): Estante[] {
  const propios = new Map<string, Libro[]>();
  const porEstado: Record<Estado, Libro[]> = { leyendo: [], pendiente: [], leido: [] };
  for (const l of libros) {
    if (l.estante) propios.set(l.estante, [...(propios.get(l.estante) ?? []), l]);
    else porEstado[estadoDe(l)].push(l);
  }
  return [
    ...[...propios]
      .sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }))
      .map(([nombre, l]) => ({ nombre, libros: l })),
    ...(['leyendo', 'pendiente', 'leido'] as const)
      .map((e) => ({ nombre: NOMBRES[e], libros: porEstado[e] }))
      .filter((e) => e.libros.length),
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
