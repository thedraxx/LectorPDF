export type Formato = 'pdf' | 'epub';

export interface Libro {
  /** SHA-256 del archivo, para que no entre dos veces. En los de papel es al azar. */
  id: string;
  titulo: string;
  autor: string;
  /** Formato del archivo que se agregó, o `papel` si el libro no está en la app. */
  formato: Formato | 'papel';
  /** Cantidad de páginas de un libro en papel. */
  paginas?: number;
  prestado?: { a: string; desde: number };
  /** Si el PDF se convirtió, la clave del archivo EPUB. */
  epub?: string;
  /** Formato en el que se está leyendo. Sin él es `formato`. `posicion` se refiere a este. */
  leyendoEn?: Formato;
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
  /** Número de página (PDF y papel) o CFI (EPUB). */
  posicion?: string;
  /** Avance de 0 a 1. */
  avance: number;
  /** Texto para mostrar: "Página 12 de 97" o "Capítulo 3". */
  lugar?: string;
  /** Texto del lugar donde quedó la lectura, para encontrarlo en el otro formato. */
  fragmentos?: string[];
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
  /** Versiones anteriores guardaban el EPUB como otro libro: `unificar` los junta. */
  convertidoDe?: string;
}

export const formatoActivo = (l: Libro): Formato | 'papel' => l.leyendoEn ?? l.formato;

/** Clave del archivo de un libro en el formato pedido. */
export const claveDe = (l: Libro, f: Formato): string | undefined =>
  f === l.formato ? l.id : f === 'epub' ? l.epub : undefined;

/**
 * Cambios para seguir en otro formato. La página de un PDF no existe en el EPUB: se conserva el
 * porcentaje y un fragmento del texto, y el lector busca ese punto al abrir.
 */
export function cambioDeFormato(l: Libro, f: Formato): Partial<Libro> {
  if (f === formatoActivo(l)) return {};
  return {
    leyendoEn: f,
    posicion: undefined,
    lugar: undefined,
    avance: l.terminado ? 0 : l.avance,
  };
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
  fragmentos: string[] | undefined;
}

export interface EntradaIndice {
  titulo: string;
  destino: string;
  nivel: number;
}
