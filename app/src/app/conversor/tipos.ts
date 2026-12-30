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
  /** Escrito con una fuente de matemática. */
  mate?: boolean;
}

export type Palabra = Caracter;

export interface Estilo {
  negrita: boolean;
  cursiva: boolean;
  sup: boolean;
  sub?: boolean;
}

export interface Tramo extends Estilo {
  texto: string;
  /** Hoja de un número de nota: su párrafo puede haber empezado en la anterior. */
  pagina?: number;
  /** Un exponente: no es el número de una nota. */
  mate?: boolean;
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
  /** La imagen es una fórmula. El ancho va en letras del cuerpo, para que acompañe al texto. */
  formula?: { ancho: number; texto: string };
  /** Sigue la frase que una fórmula dejó a medias. */
  sigue?: boolean;
  filas?: string[][];
  /** Nota al pie de su página. */
  pie?: boolean;
}

export interface Caja {
  x0: number;
  x1: number;
  top: number;
  bottom: number;
}

export interface Dibujo extends Caja {
  /** Tiene curvas o líneas inclinadas: no es un borde ni un subrayado. */
  libre: boolean;
}

export interface PaginaLeida {
  ancho: number;
  alto: number;
  caracteres: Caracter[];
  imagenes: Caja[];
  /** Trazos rectos: con ellos se arman las tablas. */
  trazos: Caja[];
  /** Todo lo dibujado con líneas o rellenos. Con ellos se encuentran los gráficos. */
  dibujos: Dibujo[];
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
  formulas: number;
  notas: number;
  encabezados: number;
  /** Porcentajes. */
  cortados: number;
  rotos: number;
  veredicto: 'bueno' | 'revisar' | 'malo';
  avisos: string[];
}

export const textoDe = (b: { tramos: Tramo[] }): string => b.tramos.map((t) => t.texto).join('');
