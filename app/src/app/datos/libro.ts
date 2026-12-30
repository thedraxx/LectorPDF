import type { Marca, Ritmo } from './ritmo';
import type { Subrayado } from './subrayados';

export type Formato = 'pdf' | 'epub';

export interface Sinopsis {
  texto: string;
  /** Artículo de Wikipedia de donde sale. */
  enlace: string;
}

export interface Saga {
  nombre: string;
  /** "1", "2.5" o "1-3" si reúne varios. */
  numero: string;
}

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
  /** La tapa se encontró en internet y nadie la eligió: se puede cambiar por otra mejor. */
  tapaAutomatica?: boolean;
  /** Se eligió quedarse con la tapa del archivo. */
  tapaFija?: boolean;
  sinopsis?: Sinopsis;
  /** Cuándo se buscó su portada y su sinopsis. */
  buscado?: number;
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
  /** Se leyó, pero no se sabe cuándo: no cuenta en ningún año. */
  leidoSinFecha?: boolean;
  saga?: Saga;
  /** Velocidad de lectura medida en la app. */
  ritmo?: Ritmo;
  /** Páginas anotadas de un libro en papel, para calcular el ritmo. */
  anotadas?: Marca[];
  isbn?: string;
  /** Número del libro en Goodreads, si se importó de ahí. */
  goodreads?: string;
  /** De 1 a 5. */
  puntaje?: number;
  subrayados?: Subrayado[];
  estante?: string;
  /** Lugar elegido a mano. Vale solo mientras el libro siga en ese estante. */
  orden?: { en: string; n: number };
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
    avance: estaLeido(l) ? 0 : l.avance,
  };
}

/** Los PDF rara vez empiezan con la tapa; los EPUB suelen traerla. */
export const aceptaTapa = (l: Libro) =>
  !l.tapaFija && (l.tapaEditada ? !!l.tapaAutomatica : l.formato === 'pdf' || !l.tapa);

export const faltaBuscar = (l: Libro) => !l.buscado && !!l.autor.trim() && !!l.titulo.trim();

export const estaLeido = (l: Libro) => !!l.terminado || !!l.leidoSinFecha;

export type Estado = 'leyendo' | 'pendiente' | 'leido';

export function estadoDe(l: Libro): Estado {
  if (estaLeido(l)) return 'leido';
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
