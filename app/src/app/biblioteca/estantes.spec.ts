import { TestBed } from '@angular/core/testing';
import { BaseLocal } from '../datos/base-local';
import { Biblioteca } from '../datos/biblioteca';
import { Libro } from '../datos/libro';
import { Preferencias } from '../datos/preferencias';
import { armarEstantes, ordenarPor, recibe, tono } from './estantes';

const libro = (id: string, extra: Partial<Libro> = {}): Libro => ({
  id,
  titulo: id,
  autor: '',
  formato: 'papel',
  agregado: 1,
  avance: 0,
  revision: 1,
  ...extra,
});
const ver = (l: Libro[]) => l.map((x) => x.id).join('');

describe('estantería', () => {
  it('respeta el orden a mano y pone adelante los que llegan después', () => {
    const en = 'pendiente';
    const [e] = armarEstantes([
      libro('a', { orden: { en, n: 2 } }),
      libro('nuevo'),
      libro('b', { orden: { en, n: 0 } }),
      libro('c', { orden: { en, n: 1 } }),
      libro('d', { orden: { en: 'leido', n: 0 } }), // era el lugar en otro estante
    ]);
    expect(e.libros.map((l) => l.id)).toEqual(['nuevo', 'd', 'b', 'c', 'a']);
  });

  it('ordena los estantes como se eligió', () => {
    const libros = [libro('a'), libro('b', { terminado: 1 }), libro('c', { estante: 'Favoritos' })];
    const nombres = (orden?: string[]) => armarEstantes(libros, orden).map((e) => e.nombre);
    expect(nombres()).toEqual(['Favoritos', 'Por leer', 'Leídos']);
    expect(nombres(['leido', 'no-existe', 'pendiente'])).toEqual([
      'Leídos',
      'Por leer',
      'Favoritos',
    ]);
  });

  it('un estante automático no acepta libros de otro estado', () => {
    expect(recibe('leido', libro('a'))).toBe(false);
    expect(recibe('pendiente', libro('a', { estante: 'Favoritos' }))).toBe(true);
    expect(recibe('propio-Favoritos', libro('a'))).toBe(true);
    const prestado = libro('a', { prestado: { a: 'Ana', desde: 1 } });
    expect([recibe('propio-X', prestado), recibe('prestados', prestado)]).toEqual([false, true]);
  });

  it('acomoda por autor y saga, puntaje y color', () => {
    const saga = (numero: string) => ({ saga: { nombre: 'S', numero } });
    const l = [
      libro('a', { autor: 'Andrzej Sapkowski', ...saga('10'), puntaje: 3, color: '#0000ff' }),
      libro('b', { autor: 'Sapkowski, Andrzej', ...saga('2'), color: '#808080' }),
      libro('c', { autor: 'Jorge Luis Borges', puntaje: 5, color: '#ff0000' }),
      libro('d'),
    ];
    expect(ver(ordenarPor(l, 'autor'))).toBe('cbad');
    expect(ver(ordenarPor(l, 'puntaje'))).toBe('cabd');
    expect(ver(ordenarPor(l, 'color'))).toBe('cabd');
    expect(tono('#00ff00')).toBe(120);
  });

  it('guarda el orden, muda de estante y renombra', async () => {
    const base = TestBed.inject(BaseLocal);
    for (const l of await base.listar()) await base.borrar(l.id);
    await base.guardarFichas([libro('a'), libro('b'), libro('c', { estante: 'Viejo' })]);
    const b = TestBed.inject(Biblioteca);
    const p = TestBed.inject(Preferencias);
    p.ordenEstantes.set(['pendiente', 'propio-Viejo']);
    await b.cargar();
    await b.acomodar('propio-Viejo', ['c', 'a'], { a: 'Viejo' });
    await b.renombrarEstante('Viejo', 'Nuevo');
    const estantes = armarEstantes(await base.listar(), p.ordenEstantes());
    expect(estantes.map((e) => [e.nombre, ver(e.libros)])).toEqual([
      ['Por leer', 'b'],
      ['Nuevo', 'ca'],
    ]);
    await b.acomodar('pendiente', ['a', 'b'], { a: undefined });
    await b.soltarOrden(['a', 'b']);
    expect((await base.listar()).filter((l) => l.orden).map((l) => l.id)).toEqual(['c']);
  });
});
