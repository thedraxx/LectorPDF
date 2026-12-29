export type Formato = 'pdf' | 'epub';

export interface Libro {
  /** SHA-256 del archivo: el mismo libro nunca entra dos veces. */
  id: string;
  titulo: string;
  autor: string;
  formato: Formato;
  tapa?: Blob;
  agregado: number;
  abierto?: number;
  /** Número de página (PDF) o CFI (EPUB). */
  posicion?: string;
  /** Avance de 0 a 1. */
  avance: number;
  /** Texto para mostrar: "Página 12 de 97" o "Capítulo 3". */
  lugar?: string;
  /** Marcas de posición de un EPUB: calcularlas tarda, así que se guardan. */
  marcas?: string;
}

export interface Ficha {
  titulo: string;
  autor: string;
  tapa?: Blob;
}

export interface Lugar {
  posicion: string;
  avance: number;
  lugar: string;
}

export interface EntradaIndice {
  titulo: string;
  destino: string;
  nivel: number;
}
