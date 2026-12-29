export const TAPA = { ancho: 800, alto: 1200 };

export interface Encuadre {
  /** 1 es la imagen más chica que llena toda la tapa. */
  zoom: number;
  /** Centro del recorte, de 0 a 1 sobre la imagen. */
  x: number;
  y: number;
}

/** Parte de la imagen que entra en la tapa. Nunca se sale de la imagen. */
export function recorte(ancho: number, alto: number, e: Encuadre) {
  const escala = Math.max(TAPA.ancho / ancho, TAPA.alto / alto) * Math.max(1, e.zoom);
  const w = TAPA.ancho / escala;
  const h = TAPA.alto / escala;
  const entre = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(0, max));
  return { x: entre(e.x * ancho - w / 2, ancho - w), y: entre(e.y * alto - h / 2, alto - h), w, h };
}
