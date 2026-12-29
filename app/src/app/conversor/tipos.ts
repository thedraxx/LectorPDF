export interface Caracter {
  texto: string;
  x0: number;
  x1: number;
  /** Medidas desde arriba de la página. */
  top: number;
  bottom: number;
  tam: number;
  negrita: boolean;
  cursiva: boolean;
}

export type Palabra = Caracter;

export interface Estilo {
  negrita: boolean;
  cursiva: boolean;
  sup: boolean;
}

export interface Tramo extends Estilo {
  texto: string;
}

export interface Linea {
  tramos: Tramo[];
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  tam: number;
  pagina: number;
  /** Bordes de su columna. */
  margen: number;
  derecha: number;
  banda: number;
  columna: number;
}

export interface Bloque {
  tipo: 'p' | 'h' | 'img' | 'tabla';
  pagina: number;
  tramos: Tramo[];
  nivel: number;
  tam: number;
  imagen?: Uint8Array;
  filas?: string[][];
}

export interface Caja {
  x0: number;
  x1: number;
  top: number;
  bottom: number;
}

export interface PaginaLeida {
  ancho: number;
  alto: number;
  caracteres: Caracter[];
  imagenes: Caja[];
  /** Trazos rectos: con ellos se arman las tablas. */
  trazos: Caja[];
}

export interface EntradaMarcador {
  nivel: number;
  titulo: string;
  pagina: number;
}

export interface Informe {
  tipo: 'texto' | 'escaneado' | 'ocr';
  paginas: number;
  paginasColumnas: number;
  paginasImagen: number;
  palabras: number;
  capitulos: number;
  imagenes: number;
  tablas: number;
  notas: number;
  encabezados: number;
  /** Porcentajes. */
  cortados: number;
  rotos: number;
  veredicto: 'bueno' | 'revisar' | 'malo';
  avisos: string[];
}

export const textoDe = (b: { tramos: Tramo[] }): string => b.tramos.map((t) => t.texto).join('');
