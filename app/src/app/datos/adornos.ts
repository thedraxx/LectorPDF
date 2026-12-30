/** Medidas en centímetros, como en la vista 3D. */
export const ADORNOS = [
  { tipo: 'planta', nombre: 'Planta', ancho: 11, alto: 23 },
  { tipo: 'cactus', nombre: 'Cactus', ancho: 9, alto: 14 },
  { tipo: 'gato', nombre: 'Gato', ancho: 13, alto: 18 },
  { tipo: 'globo', nombre: 'Globo terráqueo', ancho: 18, alto: 23 },
  { tipo: 'lampara', nombre: 'Lámpara', ancho: 15, alto: 20 },
  { tipo: 'reloj', nombre: 'Reloj', ancho: 12, alto: 14 },
  { tipo: 'vela', nombre: 'Vela', ancho: 10, alto: 12 },
  { tipo: 'taza', nombre: 'Taza', ancho: 12, alto: 9 },
] as const;
export type TipoAdorno = (typeof ADORNOS)[number]['tipo'];

export interface Adorno {
  id: string;
  tipo: TipoAdorno;
  /** Clave del estante. */
  en: string;
  /** Cuántos libros tiene a la izquierda. */
  n: number;
}

export const MAXIMO_ADORNOS = 60;

export const datosDe = (tipo: TipoAdorno) => ADORNOS.find((a) => a.tipo === tipo)!;

/** Deja solo los que se entienden: vienen de una copia de seguridad o de otra versión. */
export function adornosValidos(v: unknown): Adorno[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (a): a is Adorno =>
        ADORNOS.some((x) => x.tipo === a?.tipo) &&
        typeof a.id === 'string' &&
        typeof a.en === 'string' &&
        Number.isInteger(a.n) &&
        a.n >= 0,
    )
    .slice(0, MAXIMO_ADORNOS)
    .map(({ id, tipo, en, n }) => ({ id, tipo, en, n }));
}

/** Los que trae la biblioteca al estrenarla. Van al final de su estante, o del primero. */
export const DE_ENTRADA: readonly Adorno[] = [
  { id: 'lampara-de-entrada', tipo: 'lampara', en: 'leyendo', n: 99 },
  { id: 'planta-de-entrada', tipo: 'planta', en: 'leido', n: 99 },
];
