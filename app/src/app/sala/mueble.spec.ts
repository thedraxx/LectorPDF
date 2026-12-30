import { Pieza, anotarAdornos, conAdornos } from '../biblioteca/estantes';
import { Adorno, adornosValidos } from '../datos/adornos';
import { Libro } from '../datos/libro';
import { MUEBLE, medidaDe, repartir } from './mueble';

const libro = (n: number, extra: Partial<Libro> = {}): Libro => ({
  id: (n * 7919).toString(16).padStart(8, '0'),
  titulo: `Libro ${n}`,
  autor: '',
  formato: 'pdf',
  agregado: 0,
  avance: 0,
  ...extra,
});
const adorno = (id: string, en: string, n: number): Adorno => ({ id, tipo: 'gato', en, n });
const estante = (clave: string, libros: Libro[]) => ({ clave, nombre: clave, libros });
const ids = (piezas: Pieza[]) => piezas.map((p) => p.adorno?.id ?? p.libro!.titulo.slice(6));

describe('adornos', () => {
  const libros = [1, 2, 3].map((n) => libro(n));

  it('van entre los libros, y los que sobran al final', () => {
    const [e] = conAdornos(
      [estante('leido', libros)],
      [adorno('a', 'leido', 1), adorno('b', 'leido', 99), adorno('c', 'leido', 1)],
    );
    expect(ids(e.piezas)).toEqual(['1', 'a', 'c', '2', '3', 'b']);
  });

  it('si su estante ya no está, pasan al primero', () => {
    const r = conAdornos(
      [estante('leyendo', [libros[0]]), estante('leido', [libros[1]])],
      [adorno('a', 'propio-Viejo', 0)],
    );
    expect(r.map((e) => ids(e.piezas))).toEqual([['a', '1'], ['2']]);
  });

  it('anotan cuántos libros tienen antes y conservan los de otros estantes', () => {
    const otros = [adorno('x', 'leido', 4)];
    const piezas: Pieza[] = [
      { id: '1', libro: libros[0] },
      { id: 'a', adorno: adorno('a', 'leido', 0) },
      { id: '2', libro: libros[1] },
      { id: 'b', adorno: adorno('b', 'leyendo', 9) },
    ];
    const r = anotarAdornos([...otros, adorno('a', 'leido', 0)], 'leyendo', piezas);
    expect(r.map((a) => [a.id, a.en, a.n])).toEqual([
      ['x', 'leido', 4],
      ['a', 'leyendo', 1],
      ['b', 'leyendo', 2],
    ]);
  });

  it('descarta los que no se entienden', () => {
    const bueno = adorno('a', 'leido', 0);
    expect(
      adornosValidos([bueno, { ...bueno, tipo: 'dragón' }, null, { ...bueno, n: -1 }, 'x']),
    ).toEqual([bueno]);
    expect(adornosValidos('nada')).toEqual([]);
  });
});

describe('mueble', () => {
  const piezas = (n: number): Pieza[] =>
    Array.from({ length: n }, (_, i) => ({ id: String(i), libro: libro(i) }));

  it('ningún libro se sale de su tabla ni pisa a otro', () => {
    const { filas } = repartir([{ clave: 'leido', nombre: 'Leídos', piezas: piezas(200) }]);
    expect(filas.flatMap((f) => f.puestos)).toHaveLength(200);
    for (const f of filas) {
      let borde = 0;
      for (const p of f.puestos) {
        const medio = medidaDe(p.pieza.libro!).ancho / 2;
        expect(p.x - medio).toBeGreaterThanOrEqual(borde - 0.001);
        borde = p.x + medio;
      }
      expect(borde).toBeLessThanOrEqual(MUEBLE.ancho);
    }
  });

  it('cada estante empieza en una tabla nueva y los muebles quedan parejos', () => {
    const r = repartir(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((c) => ({ clave: c, nombre: c, piezas: piezas(2) })),
    );
    expect([r.muebles, r.niveles]).toEqual([2, 3]);
    expect(r.filas.map((f) => [f.clave, f.mueble, f.nivel])).toEqual([
      ['a', 0, 0],
      ['b', 0, 1],
      ['c', 0, 2],
      ['d', 1, 0],
      ['e', 1, 1],
      ['f', 1, 2],
    ]);
  });

  it('sin libros hay un mueble vacío', () => {
    expect(repartir([])).toEqual({ filas: [], muebles: 1, niveles: 2, ancho: MUEBLE.angosto });
  });

  it('el mueble es chico mientras cada estante entra en una tabla', () => {
    const con = (n: number) =>
      repartir([
        { clave: 'leyendo', nombre: 'Leyendo', piezas: piezas(1) },
        { clave: 'leido', nombre: 'Leídos', piezas: piezas(n) },
      ]);
    expect([con(5).ancho, con(5).niveles]).toEqual([MUEBLE.angosto, 2]);
    expect([con(30).ancho, con(30).niveles]).toEqual([MUEBLE.ancho, 3]);
  });
});
