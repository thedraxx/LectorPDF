export type Formato = 'pdf' | 'epub';

export interface Libro {
  /** SHA-256 del archivo: el mismo libro nunca entra dos veces. */
  id: string;
  titulo: string;
  autor: string;
  formato: Formato;
  tapa?: Blob;
  /** La tapa que traía el archivo. Se guarda solo si `tapa` fue reemplazada a mano. */
  tapaOriginal?: Blob;
  tapaEditada?: boolean;
  contratapa?: Blob;
  /** Foto del lomo. Si está, reemplaza al color y al título. */
  lomo?: Blob;
  /** Color del lomo elegido a mano. Sin él se usa `color`. */
  colorLomo?: string;
  colorHojas?: string;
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
  /** Color dominante de la tapa, para pintar el lomo. */
  color?: string;
  /** Fecha en que se marcó como leído. */
  terminado?: number;
  /** De 1 a 5. */
  puntaje?: number;
  estante?: string;
  /** Versión del método que sacó tapa y título del archivo. */
  revision?: number;
  /** Si es un EPUB hecho acá, el id del PDF de origen. */
  convertidoDe?: string;
}

export type Estado = 'leyendo' | 'pendiente' | 'leido';

export function estadoDe(l: Libro): Estado {
  if (l.terminado) return 'leido';
  return l.abierto ? 'leyendo' : 'pendiente';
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
