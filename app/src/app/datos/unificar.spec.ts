import { TestBed } from '@angular/core/testing';
import { BaseLocal } from './base-local';
import { Biblioteca } from './biblioteca';
import { Libro, cambioDeFormato, estadoDe } from './libro';
import { unificar } from './unificar';

const libro = (id: string, extra: Partial<Libro> = {}): Libro => ({
  id,
  titulo: id,
  autor: '',
  formato: 'pdf',
  agregado: 1,
  avance: 0,
  revision: 99,
  ...extra,
});
const epub = (extra: Partial<Libro> = {}) =>
  libro('e', { formato: 'epub', convertidoDe: 'p', ...extra });

describe('un libro con dos formatos', () => {
  it('conserva el leído del PDF al sumarle el EPUB', () => {
    const [{ libro: l, sobra }] = unificar([
      libro('p', { terminado: 5, puntaje: 4, abierto: 9 }),
      epub(),
    ]);
    expect(sobra).toBe('e');
    expect(l).toMatchObject({ id: 'p', epub: 'e', terminado: 5, puntaje: 4 });
    expect(estadoDe(l)).toBe('leido');
  });

  it('sigue la lectura más reciente', () => {
    const conEpub = epub({ abierto: 20, posicion: 'cfi', avance: 0.7 });
    const [{ libro: l }] = unificar([
      libro('p', { abierto: 10, posicion: '3', avance: 0.1 }),
      conEpub,
    ]);
    expect(l).toMatchObject({ leyendoEn: 'epub', posicion: 'cfi', avance: 0.7 });
  });

  it('no toca un EPUB cuyo PDF ya no está', () => {
    expect(unificar([epub(), libro('otro')])).toEqual([]);
  });

  it('cambia de formato sin perder por dónde iba', () => {
    const l = libro('p', { epub: 'e', posicion: '40', avance: 0.4 });
    expect(cambioDeFormato(l, 'epub')).toEqual({
      leyendoEn: 'epub',
      posicion: undefined,
      lugar: undefined,
      avance: 0.4,
    });
    expect(cambioDeFormato(l, 'pdf')).toEqual({});
    expect(cambioDeFormato({ ...l, terminado: 1 }, 'epub').avance).toBe(0);
  });

  it('une los que ya estaban guardados y borra los dos archivos juntos', async () => {
    const base = TestBed.inject(BaseLocal);
    for (const l of await base.listar()) await base.borrar(l.id);
    await base.guardar(libro('p', { terminado: 5 }), new ArrayBuffer(1));
    await base.guardar(epub(), new ArrayBuffer(2));
    const b = TestBed.inject(Biblioteca);
    await b.cargar();
    expect(b.libros().map((l) => [l.id, l.epub])).toEqual([['p', 'e']]);
    expect((await base.listar()).length).toBe(1);
    expect((await b.archivo(b.libros()[0], 'epub')).byteLength).toBe(2);
    await b.quitar('p');
    expect(await base.archivo('p')).toBeUndefined();
    expect(await base.archivo('e')).toBeUndefined();
  });

  it('al volver a convertir reemplaza el archivo y conserva el avance', async () => {
    const base = TestBed.inject(BaseLocal);
    for (const l of await base.listar()) await base.borrar(l.id);
    await base.guardar(libro('p', { avance: 0.5, posicion: '9', abierto: 1 }), new ArrayBuffer(1));
    const b = TestBed.inject(Biblioteca);
    await b.cargar();
    const archivo = (n: number) => ({ arrayBuffer: async () => new ArrayBuffer(n) }) as Blob;
    await b.agregarEpub(b.libros()[0], archivo(3));
    const primero = b.libros()[0].epub!;
    await b.actualizar('p', { posicion: 'cfi', avance: 0.6 });
    await b.agregarEpub(b.libros()[0], archivo(4));
    expect(b.libros()).toHaveLength(1);
    expect(b.libros()[0]).toMatchObject({ leyendoEn: 'epub', avance: 0.6, posicion: undefined });
    expect(await base.archivo(primero)).toBeUndefined();
  });
});
