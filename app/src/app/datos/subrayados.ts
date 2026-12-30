import { Libro } from './libro';

export const COLORES = [
  { valor: 'amarillo', nombre: 'Amarillo', css: '#f2c21a' },
  { valor: 'verde', nombre: 'Verde', css: '#45b36b' },
  { valor: 'azul', nombre: 'Azul', css: '#4a9be8' },
  { valor: 'rosa', nombre: 'Rosa', css: '#ea5d8f' },
] as const;
export type ColorSubrayado = (typeof COLORES)[number]['valor'];
export const cssDe = (c: ColorSubrayado) => COLORES.find((x) => x.valor === c)?.css ?? '#f2c21a';

/** Posición en el texto de una página, contando caracteres. */
export interface AnclaPdf {
  pagina: number;
  desde: number;
  hasta: number;
}

/** Un mismo pasaje tiene un lugar distinto en cada formato. El que falta se busca por el texto. */
export interface Anclas {
  pdf?: AnclaPdf;
  epub?: string;
}

export interface Subrayado extends Anclas {
  id: string;
  texto: string;
  color: ColorSubrayado;
  nota?: string;
  creado: number;
  /** Punto del libro, de 0 a 1, para ordenarlos y encontrarlos en el otro formato. */
  avance: number;
  /** "Página 12 de 97" o "Capítulo 3". */
  lugar: string;
}

export const enOrden = (l: readonly Subrayado[] = []) =>
  [...l].sort((a, b) => a.avance - b.avance || a.creado - b.creado);

/** Para llevarse las notas a cualquier editor de texto. */
export function aMarkdown(l: Libro): string {
  const citas = enOrden(l.subrayados).map((s) =>
    [
      s.texto && `> ${s.texto.replace(/\n+/g, '\n> ')}`,
      s.nota,
      s.lugar && `*${s.lugar.replace(/ de \d+$/, '')}*`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
  return [`# ${l.titulo}`, l.autor, ...citas].filter(Boolean).join('\n\n') + '\n';
}
