import { TestBed } from '@angular/core/testing';
import { armarEstantes } from '../biblioteca/estantes';
import { BaseLocal } from './base-local';
import { Biblioteca } from './biblioteca';
import {
  ErrorGoodreads,
  crearLibros,
  decodificar,
  leerCsv,
  leerDia,
  leerGoodreads,
  planear,
  separarSaga,
} from './goodreads';
import { Libro, estadoDe } from './libro';
import { elegirPorIsbn } from './tapas-abiertas';

const CABECERA =
  'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies';
const CSV = `${CABECERA}
1,"El último deseo (Geralt de Rivia, #1)",Andrzej  Sapkowski,"Sapkowski, Andrzej",,"=""8498890373""","=""9788498890372""",5,4.17,Alamut,Paperback,254,2002,1993,2024/03/09,2023/12/25,"favoritos, fantasia","favoritos (#1), fantasia (#2)",read,"Buenísimo, dice ""no"".
Segunda línea, con coma",,,1,1
2,Rayuela,Julio Cortázar,"Cortázar, Julio",,"=""""","=""""",0,4.2,,,,,1963,,2024/05/01,"currently-reading, fantasia","",currently-reading,,,,1,0
3,Ficciones,Jorge Luis Borges,"Borges, Jorge Luis",,,,4,4.4,,,,,1944,,2020/01/02,,,read,,,,1,0
4,Ulises,James Joyce,"Joyce, James",,,,0,3.7,,,,,1922,,2021/01/02,did-not-finish,,did-not-finish,,,,0,0
5,Emma,Jane Austen,"Austen, Jane",,,,0,4.0,,,,,1815,,2022/02/03,to-read,,to-read,,,,0,0
`;
const libro = (extra: Partial<Libro>): Libro => ({
  id: 'x',
  titulo: 'Emma',
  autor: 'Jane Austen',
  formato: 'pdf',
  agregado: 1,
  avance: 0,
  ...extra,
});

describe('goodreads', () => {
  it('lee cada dato de la exportación', () => {
    const [deseo, rayuela, , ulises] = leerGoodreads(CSV);
    expect(deseo).toMatchObject({
      titulo: 'El último deseo',
      autor: 'Andrzej Sapkowski',
      saga: { nombre: 'Geralt de Rivia', numero: '1' },
      isbn: '9788498890372',
      paginas: 254,
      puntaje: 5,
      estado: 'leido',
      etiquetas: ['Favoritos', 'Fantasia'],
    });
    expect(new Date(deseo.leido!).toDateString()).toBe(new Date(2024, 2, 9).toDateString());
    expect(rayuela).toMatchObject({ estado: 'leyendo', isbn: undefined, puntaje: undefined });
    expect(rayuela.etiquetas).toEqual(['Fantasia']);
    expect(ulises).toMatchObject({ estante: 'Abandonados', etiquetas: [] });
  });

  it('entiende el archivo guardado con Excel en español', () => {
    const filas = leerCsv('\ufeffTitle;Author;Exclusive Shelf\r\nUno;"A; B";read\r\n');
    expect(filas[1]).toEqual(['Uno', 'A; B', 'read']);
    expect(decodificar(Uint8Array.from([0x41, 0xf1, 0x6f]).buffer)).toBe('Año');
    expect(leerDia('9/3/2024')).toBe(leerDia('2024/03/09'));
  });

  it('rechaza otro CSV y fechas imposibles', () => {
    expect(() => leerGoodreads('a,b\n1,2')).toThrow(ErrorGoodreads);
    expect(() => leerGoodreads('')).toThrow(ErrorGoodreads);
    expect(leerDia('2024/02/31')).toBeUndefined();
    expect(leerDia('3024/02/01')).toBeUndefined();
    expect(leerDia('')).toBeUndefined();
  });

  it('separa la saga sin romper otros paréntesis', () => {
    expect(separarSaga('¡Guardias! (Mundodisco, #8; Guardia, #1)').saga).toEqual({
      nombre: 'Mundodisco',
      numero: '8',
    });
    expect(separarSaga('Trilogía (Fundación #1-3)').saga?.numero).toBe('1-3');
    expect(separarSaga('Poemas (1920-1930)')).toEqual({ titulo: 'Poemas (1920-1930)' });
  });

  it('un leído sin fecha queda leído y no cuenta en ningún año', () => {
    const libros = crearLibros(leerGoodreads(CSV), false);
    const [deseo, rayuela, ficciones] = libros;
    expect(libros.map(estadoDe)).toEqual(['leido', 'leyendo', 'leido', 'pendiente', 'pendiente']);
    expect(new Date(deseo.terminado!).getFullYear()).toBe(2024);
    expect(ficciones).toMatchObject({ leidoSinFecha: true, puntaje: 4 });
    expect(ficciones.terminado).toBeUndefined();
    expect(rayuela.estante).toBeUndefined();
  });

  it('con etiquetas usa la que reúne más libros', () => {
    const estantes = crearLibros(leerGoodreads(CSV), true).map((l) => l.estante);
    expect(estantes).toEqual(['Fantasia', 'Fantasia', undefined, 'Abandonados', undefined]);
  });

  it('no duplica ni pisa lo que ya está', () => {
    const filas = leerGoodreads(CSV);
    const mios = [
      libro({ id: 'a', titulo: 'ficciones', autor: 'Borges, Jorge Luis', puntaje: 2 }),
      libro({ id: 'b' }),
      libro({ id: 'c', titulo: 'Otro título', goodreads: '2' }),
    ];
    const plan = planear(filas, mios);
    expect(plan.nuevos.map((g) => g.goodreads)).toEqual(['1', '4']);
    expect(plan.completar).toEqual([{ id: 'a', cambios: { leidoSinFecha: true } }]);
    expect(plan.iguales).toBe(2);
    expect(planear(filas, crearLibros(filas, false)).iguales).toBe(5);
  });

  it('guarda, completa y se puede deshacer', async () => {
    const base = TestBed.inject(BaseLocal);
    for (const l of await base.listar()) await base.borrar(l.id);
    await base.guardarFicha(libro({ id: 'a', titulo: 'Ficciones', autor: 'Jorge Luis Borges' }));
    const b = TestBed.inject(Biblioteca);
    b.fuentes = { ...b.fuentes, isbn: async () => new Map() };
    await b.cargar();
    const deshacer = await b.importar(planear(leerGoodreads(CSV), b.libros()), false);
    expect((await base.listar()).length).toBe(5);
    expect(b.libros().find((l) => l.id === 'a')).toMatchObject({ puntaje: 4, leidoSinFecha: true });
    await deshacer();
    expect((await base.listar()).map((l) => [l.id, l.puntaje])).toEqual([['a', undefined]]);
  });

  it('deja los abandonados al final', () => {
    const nombres = armarEstantes(crearLibros(leerGoodreads(CSV), true)).map((e) => e.nombre);
    expect(nombres).toEqual(['Fantasia', 'Por leer', 'Leídos', 'Abandonados']);
  });

  it('relaciona cada ISBN con su tapa', () => {
    const docs = [
      {
        title: 'A',
        cover_i: 1,
        isbn: ['111', '222'],
        editions: { docs: [{ title: 'A', cover_i: 5, isbn: ['111'] }] },
      },
      { title: 'Sin tapa', isbn: ['333'] },
    ];
    const tapas = elegirPorIsbn(docs, ['111', '222', '333', '444']);
    expect([...tapas]).toEqual([
      ['111', 5],
      ['222', 1],
    ]);
  });
});
