export interface Medida {
  ancho: number;
  alto: number;
}

export const TAPA: Medida = { ancho: 800, alto: 1200 };
export const LOMO: Medida = { ancho: 200, alto: 1200 };

export interface Encuadre {
  /** 1 es la imagen más chica que llena todo el recorte. */
  zoom: number;
  /** Centro del recorte, de 0 a 1 sobre la imagen. */
  x: number;
  y: number;
}

/** Parte de la imagen que entra en el recorte. Nunca se sale de la imagen. */
export function recorte(ancho: number, alto: number, e: Encuadre, m: Medida = TAPA) {
  const escala = Math.max(m.ancho / ancho, m.alto / alto) * Math.max(1, e.zoom);
  const w = m.ancho / escala;
  const h = m.alto / escala;
  const entre = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(0, max));
  return { x: entre(e.x * ancho - w / 2, ancho - w), y: entre(e.y * alto - h / 2, alto - h), w, h };
}
