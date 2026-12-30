import { Libro } from './libro';

/** Una imagen guardada como datos sueltos. */
interface Suelta {
  tipo: string;
  datos: ArrayBuffer;
}
const CARAS = ['tapa', 'tapaOriginal', 'contratapa', 'lomo'] as const;

/**
 * Safari en modo privado no deja guardar un `Blob` en IndexedDB, pero sí sus datos. Los demás
 * navegadores lo guardan mejor entero: no lo cargan en memoria hasta que hace falta.
 */
export async function empacar<T extends Partial<Libro>>(l: T): Promise<T> {
  const salida: Record<string, unknown> = { ...l };
  for (const cara of CARAS) {
    const b = l[cara];
    if (b instanceof Blob)
      salida[cara] = { tipo: b.type, datos: await b.arrayBuffer() } satisfies Suelta;
  }
  return salida as T;
}

export function desempacar<T extends Partial<Libro>>(l: T): T {
  if (!CARAS.some((c) => l[c] && !(l[c] instanceof Blob) && 'datos' in l[c])) return l;
  const salida: Record<string, unknown> = { ...l };
  for (const cara of CARAS) {
    const s = l[cara] as unknown as Suelta | undefined;
    if (s?.datos) salida[cara] = new Blob([s.datos], { type: s.tipo });
  }
  return salida as T;
}
