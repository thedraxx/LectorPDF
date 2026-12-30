import { Libro } from './libro';
import { anotarPagina } from './papel';
import {
  decirMeta,
  decirTiempo,
  minutosRestantes,
  proyectar,
  sumarMarca,
  sumarPaso,
} from './ritmo';
import { armarSagas, leerSaga, queSigue } from './sagas';

const libro = (extra: Partial<Libro> = {}): Libro => ({
  id: extra.titulo ?? 'x',
  titulo: 'x',
  autor: '',
  formato: 'pdf',
  agregado: 1,
  avance: 0,
  ...extra,
});
const DIA = 86_400_000;

describe('ritmo de lectura', () => {
  it('cuenta solo cuando se está leyendo', () => {
    const r = sumarPaso(undefined, 60, 0.1, 0.11)!;
    expect(r.segundos).toBe(60);
    expect(r.avance).toBeCloseTo(0.01);
    expect(sumarPaso(r, 1, 0.1, 0.11)).toBe(r); // hojear
    expect(sumarPaso(r, 900, 0.1, 0.11)).toBe(r); // quedó abierto
    expect(sumarPaso(r, 60, 0.1, 0.5)).toBe(r); // salto
    expect(sumarPaso(r, 60, 0.2, 0.1)).toBe(r); // hacia atrás
  });

  it('estima lo que falta y calla si hay pocos datos', () => {
    const ritmo = { segundos: 600, avance: 0.1 };
    expect(minutosRestantes(libro({ ritmo, avance: 0.5 }))).toBeCloseTo(50);
    expect(minutosRestantes(libro({ ritmo: { segundos: 90, avance: 0.1 } }))).toBeUndefined();
    expect(minutosRestantes(libro({ ritmo, terminado: 1 }))).toBeUndefined();
    expect(minutosRestantes(libro({ ritmo, avance: 1 }))).toBeUndefined();
  });

  it('redondea el tiempo', () => {
    expect([3, 23, 58, 92, 130, 640].map(decirTiempo)).toEqual([
      'menos de 5 min',
      '25 min',
      '1 h',
      '1 h y media',
      '2 h',
      '11 h',
    ]);
  });

  it('proyecta un libro en papel según lo anotado', () => {
    const hoy = 100 * DIA;
    const l = libro({
      paginas: 200,
      anotadas: [
        [hoy - 4 * DIA, 20],
        [hoy, 100],
      ],
    });
    const p = proyectar(l, hoy)!;
    expect(p.porDia).toBe(20);
    expect(p.termina).toBe(hoy + 5 * DIA);
    expect(proyectar({ ...l, anotadas: [[hoy, 100]] }, hoy)).toBeUndefined();
    expect(proyectar({ ...l, paginas: undefined }, hoy)).toBeUndefined();
    expect(proyectar(l, hoy + 60 * DIA)).toBeUndefined();
  });

  it('al corregir hacia atrás descarta lo anterior', () => {
    expect(
      sumarMarca(
        [
          [1, 50],
          [2, 90],
        ],
        3,
        60,
      ),
    ).toEqual([
      [1, 50],
      [3, 60],
    ]);
    expect(anotarPagina(10, 100, [[1, 5]], 9).anotadas).toEqual([
      [1, 5],
      [9, 10],
    ]);
  });

  it('compara la meta con repartirla pareja', () => {
    const julio = new Date(2026, 6, 2, 12); // mitad del año
    expect(decirMeta(8, 12, julio)).toBe('Vas 2 libros por delante. Llegás con uno cada 45 días.');
    expect(decirMeta(5, 12, julio)).toMatch(/^Vas (al día|1 libro por detrás)/);
    expect(decirMeta(2, 12, julio)).toMatch(/^Vas 4 libros por detrás/);
    expect(decirMeta(1, 12, new Date(2026, 11, 30))).toBe('Vas 10 libros por detrás.');
    expect(decirMeta(12, 12, julio)).toBe('');
    expect(decirMeta(0, 0, julio)).toBe('');
  });
});

describe('sagas', () => {
  const de = (titulo: string, numero: string, extra: Partial<Libro> = {}) =>
    libro({ titulo, saga: { nombre: extra.autor ?? 'Geralt', numero }, ...extra });

  it('ordena, cuenta y encuentra el que sigue', () => {
    const [s] = armarSagas([
      de('diez', '10'),
      de('dos', '2'),
      de('uno', '1', { terminado: 5 }),
      de('dos y medio', '2.5'),
      de('cuatro a ocho', '4-8'),
      libro({ titulo: 'suelto' }),
    ]);
    expect(s.libros.map((l) => l.titulo)).toEqual([
      'uno',
      'dos',
      'dos y medio',
      'cuatro a ocho',
      'diez',
    ]);
    expect(s).toMatchObject({ leidos: 1, faltan: [3, 9] });
    expect(s.siguiente?.titulo).toBe('dos');
    expect(queSigue(s, s.libros[3])?.titulo).toBe('diez');
    expect(queSigue(s, s.libros[4])).toBeUndefined();
  });

  it('junta la misma saga escrita distinto', () => {
    const sagas = armarSagas([
      de('a', '1', { saga: { nombre: 'Canción de Hielo y Fuego', numero: '1' } }),
      de('b', '2', { saga: { nombre: 'cancion de hielo y fuego', numero: '2' } }),
    ]);
    expect(sagas).toHaveLength(1);
    expect(sagas[0].faltan).toEqual([]);
  });

  it('valida lo que se escribe', () => {
    expect(leerSaga(' Fundación ', '2,5')).toEqual({ nombre: 'Fundación', numero: '2.5' });
    expect(leerSaga('Fundación', '1 – 3')?.numero).toBe('1-3');
    expect(leerSaga('Fundación', 'dos')).toBeUndefined();
    expect(leerSaga('', '2')).toBeUndefined();
  });
});
