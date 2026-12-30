import { armarEstantes } from '../biblioteca/estantes';
import { Libro, estadoDe } from './libro';
import { anotarPagina, cambiarPaginas, crearPapel, leerPaginas } from './papel';

const datos = { titulo: ' Rayuela ', autor: 'Julio Cortázar', paginas: 600 };

describe('libros en papel', () => {
  it('arranca en el estado elegido', () => {
    const de = (estado: 'pendiente' | 'leyendo' | 'leido') => crearPapel({ ...datos, estado }, 5);
    expect([de('pendiente'), de('leyendo'), de('leido')].map(estadoDe)).toEqual([
      'pendiente',
      'leyendo',
      'leido',
    ]);
    expect(de('leido')).toMatchObject({ titulo: 'Rayuela', formato: 'papel', terminado: 5 });
  });

  it('calcula el avance y no pasa del final', () => {
    expect(anotarPagina(150, 600)).toMatchObject({
      posicion: '150',
      avance: 0.25,
      lugar: 'Página 150 de 600',
    });
    expect(anotarPagina(900, 600)).toMatchObject({ posicion: '600', avance: 1 });
    expect(anotarPagina(40, undefined)).toMatchObject({
      posicion: '40',
      avance: 0,
      lugar: 'Página 40',
    });
  });

  it('recalcula al corregir las páginas', () => {
    const l: Libro = { ...crearPapel({ ...datos, estado: 'leyendo' }), ...anotarPagina(150, 600) };
    expect(cambiarPaginas(l, 300)).toMatchObject({ paginas: 300, avance: 0.5 });
    expect(cambiarPaginas(crearPapel({ ...datos, estado: 'pendiente' }), 300)).toEqual({
      paginas: 300,
    });
  });

  it('descarta páginas que no son un número entero', () => {
    expect(['320', ' 12 ', '', '0', '-3', '4.5', 'abc'].map(leerPaginas)).toEqual([
      320,
      12,
      ...Array(5).fill(undefined),
    ]);
  });

  it('un libro prestado sale de su estante hasta que vuelve', () => {
    const l: Libro = { ...crearPapel({ ...datos, estado: 'leido' }), estante: 'Favoritos' };
    expect(armarEstantes([l]).map((e) => e.nombre)).toEqual(['Favoritos']);
    expect(
      armarEstantes([{ ...l, prestado: { a: 'Ana', desde: 1 } }]).map((e) => e.nombre),
    ).toEqual(['Prestados']);
  });
});
