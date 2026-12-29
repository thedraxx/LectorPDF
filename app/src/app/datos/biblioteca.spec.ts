import { TestBed } from '@angular/core/testing';
import { BaseLocal } from './base-local';
import { Biblioteca } from './biblioteca';
import { detectarFormato } from './formatos';
import { Libro } from './libro';

const bytes = (t: string) => new TextEncoder().encode(t).buffer as ArrayBuffer;
const libro = (id: string, extra: Partial<Libro> = {}): Libro => ({
  id,
  titulo: id,
  autor: '',
  formato: 'pdf',
  agregado: 1,
  avance: 0,
  ...extra,
});

describe('detectarFormato', () => {
  it('mira el contenido y no el nombre', () => {
    expect(detectarFormato(bytes('%PDF-1.7 ...'))).toBe('pdf');
    expect(detectarFormato(bytes('PK\x03\x04....mimetypeapplication/epub+zip'))).toBe('epub');
    expect(detectarFormato(bytes('PK\x03\x04 un zip cualquiera'))).toBeNull();
    expect(detectarFormato(bytes(''))).toBeNull();
  });
});

describe('Biblioteca', () => {
  let base: BaseLocal;
  beforeEach(async () => {
    base = TestBed.inject(BaseLocal);
    for (const l of await base.listar()) await base.borrar(l.id);
  });

  it('recuerda la posición después de recargar', async () => {
    await base.guardar(libro('a'), bytes('datos'));
    await TestBed.inject(Biblioteca).actualizar('a', {
      posicion: '34',
      avance: 0.5,
      lugar: 'Página 34 de 67',
    });

    TestBed.resetTestingModule();
    const abierto = await TestBed.inject(Biblioteca).abrir('a');
    expect(abierto?.libro).toMatchObject({ posicion: '34', avance: 0.5, titulo: 'a' });
    expect(abierto?.datos.byteLength).toBe(5);
  });

  it('muestra primero lo último que se leyó', async () => {
    await base.guardar(libro('nuevo', { agregado: 50 }), bytes('1'));
    await base.guardar(libro('leido', { agregado: 1, abierto: 99 }), bytes('2'));
    const b = TestBed.inject(Biblioteca);
    await b.cargar();
    expect(b.libros().map((l) => l.id)).toEqual(['leido', 'nuevo']);
  });

  it('al quitar un libro borra también el archivo', async () => {
    await base.guardar(libro('a'), bytes('datos'));
    const b = TestBed.inject(Biblioteca);
    await b.cargar();
    await b.quitar('a');
    expect(b.libros()).toEqual([]);
    expect(await base.archivo('a')).toBeUndefined();
    expect(await b.abrir('a')).toBeNull();
  });

  it('no guarda archivos de otro tipo y explica por qué', async () => {
    const res = await TestBed.inject(Biblioteca).agregar([new File(['hola'], 'nota.pdf')]);
    expect(res.agregados).toBe(0);
    expect(res.avisos[0]).toContain('nota.pdf');
    expect(await base.listar()).toEqual([]);
  });
});
