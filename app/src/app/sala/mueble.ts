import { Pieza } from '../biblioteca/estantes';
import { medidas } from '../comun/lomo-libro';
import { datosDe } from '../datos/adornos';
import { Libro } from '../datos/libro';

/** Medidas del mueble, en centímetros. */
export const MUEBLE = {
  ancho: 84,
  /** Con pocos libros: uno grande se vería vacío. */
  angosto: 56,
  paso: 28,
  fondo: 23,
  tabla: 2.6,
  lado: 2.6,
  zocalo: 7,
};

export interface Medida {
  ancho: number;
  alto: number;
  fondo: number;
}

/** La misma forma que tiene el lomo en la biblioteca, pasada a centímetros. */
export function medidaDe(l: Libro): Medida {
  const { alto, grosor } = medidas(l);
  const h = alto / 8;
  return { alto: h, ancho: l.lomo ? h / 6 : grosor * 0.078, fondo: h * 0.667 };
}

export interface Puesto {
  pieza: Pieza;
  /** Centro de la pieza, desde el borde izquierdo de la fila. */
  x: number;
  /** Se muestra la tapa en lugar del lomo. */
  deFrente: boolean;
  /** Inclinación de un libro apoyado en su vecino, en radianes. */
  apoyo: number;
}

export interface Fila {
  clave: string;
  nombre: string;
  puestos: Puesto[];
  /** Mueble y tabla que le tocan, contando desde arriba a la izquierda. */
  mueble: number;
  nivel: number;
}

const HOLGURA = 0.12;
const RESPIRO = 2;

interface PorAcomodar {
  clave: string;
  nombre: string;
  piezas: Pieza[];
}

/** Cada estante empieza en una tabla nueva. */
function enTablas(estantes: PorAcomodar[], ancho: number): Omit<Fila, 'mueble' | 'nivel'>[] {
  const util = ancho - 2 * RESPIRO;
  const filas: Omit<Fila, 'mueble' | 'nivel'>[] = [];
  for (const e of estantes) {
    // los que se están leyendo van de frente, como en la mesa de una librería
    const deFrente = e.clave === 'leyendo';
    let fila: Puesto[] = [];
    let x = 0;
    const cerrar = () => {
      if (!fila.length) return;
      apoyarUltimo(fila, util - x);
      for (const p of fila) p.x += RESPIRO;
      filas.push({ clave: e.clave, nombre: e.nombre, puestos: fila });
      [fila, x] = [[], 0];
    };
    for (const pieza of e.piezas) {
      const frente = deFrente && !!pieza.libro;
      const m = pieza.libro && medidaDe(pieza.libro);
      const suyo = m ? (frente ? m.fondo + 2.5 : m.ancho) : datosDe(pieza.adorno!.tipo).ancho + 1.5;
      if (x + suyo > util) cerrar();
      fila.push({ pieza, x: x + suyo / 2, deFrente: frente, apoyo: 0 });
      x += suyo + HOLGURA;
    }
    cerrar();
  }
  return filas;
}

/** Reparte los estantes en tablas, y las tablas en muebles de un tamaño que quede bien lleno. */
export function repartir(
  estantes: PorAcomodar[],
  maximo = 5,
): {
  filas: Fila[];
  muebles: number;
  niveles: number;
  ancho: number;
} {
  let filas = enTablas(estantes, MUEBLE.angosto);
  const chico = filas.length <= 3 && filas.length === estantes.length;
  const ancho = chico ? MUEBLE.angosto : MUEBLE.ancho;
  if (!chico) filas = enTablas(estantes, ancho);
  // muebles parejos: seis tablas son dos de tres, no uno de cinco y otro casi vacío
  const muebles = Math.max(1, Math.ceil(filas.length / maximo));
  const niveles = Math.max(chico ? 2 : 3, Math.ceil(filas.length / muebles));
  return {
    filas: filas.map((f, i) => ({ ...f, mueble: Math.floor(i / niveles), nivel: i % niveles })),
    muebles,
    niveles,
    ancho,
  };
}

/** Si sobra lugar, el último libro se recuesta sobre el anterior. */
function apoyarUltimo(fila: Puesto[], sobra: number): void {
  const [previo, ultimo] = [fila.at(-2), fila.at(-1)];
  if (!previo?.pieza.libro || !ultimo?.pieza.libro || ultimo.deFrente || fila.length < 3) return;
  const [a, b] = [medidaDe(previo.pieza.libro), medidaDe(ultimo.pieza.libro)];
  const angulo = 0.16;
  // apoyado en un libro mucho más bajo quedaría en el aire
  if (sobra < 6 || a.alto < b.alto * Math.cos(angulo)) return;
  ultimo.apoyo = angulo;
  ultimo.x += b.alto * Math.sin(angulo);
}
