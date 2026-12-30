import { comparable } from './autores';
import { Libro, Saga, estaLeido } from './libro';

export interface SagaArmada {
  clave: string;
  nombre: string;
  /** En orden de lectura. */
  libros: Libro[];
  leidos: number;
  /** El primero que no se leyó. */
  siguiente?: Libro;
  /** Números que no están en la biblioteca, hasta el más alto que sí está. */
  faltan: number[];
}

export const claveDeSaga = (nombre: string) => comparable(nombre);

/** Del "1-3" de un tomo que reúne varios, el 1 y el 3. */
export function rango(numero: string): [number, number] {
  const [a, b] = numero.split('-').map(Number);
  return [a, b || a];
}

/** "2", "2,5" o "1-3". Sin número válido no hay orden posible. */
export function leerSaga(nombre: string, numero: string): Saga | undefined {
  const n = numero
    .trim()
    .replace(',', '.')
    .replace(/\s*[-–]\s*/, '-');
  const limpio = nombre.trim().replace(/\s+/g, ' ');
  return limpio && /^\d{1,4}(\.\d+)?(-\d{1,4})?$/.test(n)
    ? { nombre: limpio, numero: n }
    : undefined;
}

const deSaga = (l: Libro) => rango(l.saga!.numero);

export function armarSagas(libros: Libro[]): SagaArmada[] {
  const grupos = new Map<string, Libro[]>();
  for (const l of libros) {
    if (!l.saga) continue;
    const clave = claveDeSaga(l.saga.nombre);
    grupos.set(clave, [...(grupos.get(clave) ?? []), l]);
  }
  return [...grupos]
    .map(([clave, suyos]) => {
      const orden = suyos.sort((a, b) => deSaga(a)[0] - deSaga(b)[0] || a.agregado - b.agregado);
      const ultimo = Math.max(...orden.map((l) => deSaga(l)[1]));
      const tiene = (n: number) => orden.some((l) => deSaga(l)[0] <= n && n <= deSaga(l)[1]);
      const hasta = ultimo <= 100 ? Math.floor(ultimo) : 0;
      return {
        clave,
        nombre: orden[0].saga!.nombre,
        libros: orden,
        leidos: orden.filter(estaLeido).length,
        siguiente: orden.find((l) => !estaLeido(l)),
        faltan: Array.from({ length: hasta }, (_, i) => i + 1).filter((n) => !tiene(n)),
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Qué leer después de un libro de la saga, si está en la biblioteca. */
export function queSigue(saga: SagaArmada | undefined, l: Libro): Libro | undefined {
  if (!saga || !l.saga) return undefined;
  const [, hasta] = deSaga(l);
  return saga.libros.find((x) => x.id !== l.id && deSaga(x)[0] > hasta);
}
