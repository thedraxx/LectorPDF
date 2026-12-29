import { deleteDB, openDB } from 'idb';
import { armarEstantes, buscar } from '../biblioteca/estantes';
import { resumir, ultimosDias } from '../anio/resumen';
import { BaseLocal } from './base-local';
import { colorDominante, tintaSobre } from './color';
import { Libro } from './libro';

const libro = (id: string, extra: Partial<Libro> = {}): Libro => ({
  id,
  titulo: id,
  autor: '',
  formato: 'pdf',
  agregado: 1,
  avance: 0,
  ...extra,
});
const fecha = (a: number, m: number, d: number) => new Date(a, m - 1, d, 12).getTime();

describe('estantes', () => {
  it('pone primero los propios y reparte el resto por estado', () => {
    const e = armarEstantes([
      libro('a', { abierto: 1 }),
      libro('b'),
      libro('c', { terminado: 1, estante: 'Favoritos' }),
      libro('d', { abierto: 1, terminado: 2 }),
    ]);
    expect(e.map((x) => [x.nombre, x.libros.map((l) => l.id).join()])).toEqual([
      ['Favoritos', 'c'],
      ['Leyendo', 'a'],
      ['Por leer', 'b'],
      ['Leídos', 'd'],
    ]);
  });
  it('busca sin importar tildes ni orden', () => {
    const l = [libro('Crónica', { autor: 'García' }), libro('Otro')];
    expect(buscar(l, 'garcia cronica').map((x) => x.id)).toEqual(['Crónica']);
    expect(buscar(l, '  ')).toHaveLength(2);
  });
});

describe('resumen del año', () => {
  it('cuenta solo lo del año pedido', () => {
    const r = resumir(
      [
        libro('a', { terminado: fecha(2026, 1, 1), puntaje: 5 }),
        libro('b', { terminado: fecha(2026, 12, 31), puntaje: 4 }),
        libro('c', { terminado: fecha(2025, 12, 31), puntaje: 1 }),
        libro('d'),
      ],
      new Map([
        ['2026-03-01', 600],
        ['2025-03-01', 6000],
      ]),
      2026,
    );
    expect(r).toMatchObject({ promedio: 4.5, minutos: 10, dias: 1 });
    expect(r.leidos.map((l) => l.id)).toEqual(['a', 'b']);
  });
  it('incluye los días sin lectura', () => {
    const d = ultimosDias(new Map([['2026-12-28', 120]]), new Date(2026, 11, 28));
    expect(d).toHaveLength(14);
    expect(d[13].minutos).toBe(2);
    expect(d[0].minutos).toBe(0);
  });
});

it('elige un color vivo y una tinta legible', () => {
  const px = new Uint8ClampedArray(
    [...Array(5).fill([200, 200, 200, 255]), ...Array(4).fill([230, 30, 90, 255])].flat(),
  );
  expect(colorDominante(px)).toBe('#e61e5a');
  expect(tintaSobre('#ffffff')).toBe('#0b1420');
  expect(tintaSobre('#101820')).toBe('#ffffff');
});

it('conserva los libros guardados con la versión anterior', async () => {
  await deleteDB('lector-pdf');
  const vieja = await openDB('lector-pdf', 1, {
    upgrade(db) {
      db.createObjectStore('libros');
      db.createObjectStore('archivos');
    },
  });
  await vieja.put('libros', libro('viejo'), 'viejo');
  vieja.close();
  const base = new BaseLocal();
  expect((await base.listar()).map((l) => l.id)).toEqual(['viejo']);
  await base.sumarTiempo('2026-01-01', 30);
  await base.sumarTiempo('2026-01-01', 30);
  expect((await base.diario()).get('2026-01-01')).toBe(60);
});
