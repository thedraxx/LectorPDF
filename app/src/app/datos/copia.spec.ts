import { TestBed } from '@angular/core/testing';
import JSZip from 'jszip';
import { contarRestaurado } from '../biblioteca/copia-seguridad';
import { BaseLocal } from './base-local';
import { Copia, ErrorCopia, esLibro } from './copia';
import { Libro } from './libro';
import { Preferencias } from './preferencias';
import { Empaquetador, LectorZip, crc32 } from './zip';

const bytes = (t: string) => new TextEncoder().encode(t).buffer as ArrayBuffer;
const texto = (b?: ArrayBuffer) => new TextDecoder().decode(b);
const libro = (id: string, extra: Partial<Libro> = {}): Libro => ({
  id,
  titulo: id,
  autor: '',
  formato: 'pdf',
  agregado: 1,
  avance: 0,
  revision: 1,
  ...extra,
});

describe('zip', () => {
  it('lo que escribe lo abren otros programas', async () => {
    const z = new Empaquetador();
    z.agregar('libros/Año “ñandú”.pdf', bytes('hola'));
    z.agregar('vacío', new ArrayBuffer(0));
    const otro = await JSZip.loadAsync(await z.cerrar().arrayBuffer(), { checkCRC32: true });
    expect(await otro.file('libros/Año “ñandú”.pdf')!.async('string')).toBe('hola');
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('lee un ZIP comprimido por otro programa', async () => {
    const z = new JSZip();
    z.file('a.txt', 'texto repetido '.repeat(50));
    const datos = await z.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
    const l = await LectorZip.abrir(new Blob([datos]));
    expect(texto(await l.leer('a.txt'))).toBe('texto repetido '.repeat(50));
    expect(await l.leer('b.txt')).toBeUndefined();
  });

  it('detecta un archivo cortado o alterado', async () => {
    const z = new Empaquetador();
    z.agregar('a', bytes('contenido'));
    const datos = new Uint8Array(await z.cerrar().arrayBuffer());
    await expect(LectorZip.abrir(new Blob([datos.slice(0, 40)]))).rejects.toThrow();
    datos[33] ^= 1;
    const l = await LectorZip.abrir(new Blob([datos]));
    await expect(l.leer('a')).rejects.toThrow();
  });
});

describe('copia de seguridad', () => {
  const vaciar = async () => {
    const base = TestBed.inject(BaseLocal);
    for (const l of await base.listar()) await base.borrar(l.id);
    return base;
  };

  it('devuelve libros, archivos, tiempo y preferencias a una biblioteca vacía', async () => {
    const base = await vaciar();
    await base.guardar(libro('a', { titulo: 'Uno/Dos', posicion: '34', puntaje: 4 }), bytes('pdf'));
    await base.guardarEpub('a', 'a-epub', bytes('epub'));
    await base.guardarFicha(libro('p', { formato: 'papel', prestado: { a: 'Ana', desde: 5 } }));
    await base.unirDiario([['2020-01-05', 90]]);
    TestBed.inject(Preferencias).cambiarMeta(12);
    const zip = await TestBed.inject(Copia).crear();

    await vaciar();
    TestBed.inject(Preferencias).cambiarMeta(-12);
    const r = await TestBed.inject(Copia).restaurar(zip);
    expect(r).toEqual({ nuevos: 2, actualizados: 0, iguales: 0, fallidos: [] });
    const [a, p] = (await base.listar()).sort((x, y) => x.id.localeCompare(y.id));
    expect(a).toMatchObject({ titulo: 'Uno/Dos', posicion: '34', puntaje: 4, epub: 'a-epub' });
    expect(p.prestado?.a).toBe('Ana');
    expect(texto(await base.archivo('a'))).toBe('pdf');
    expect(texto(await base.archivo('a-epub'))).toBe('epub');
    expect(TestBed.inject(Preferencias).meta()).toBe(12);

    await TestBed.inject(Copia).restaurar(zip);
    expect((await base.diario()).get('2020-01-05')).toBe(90);
  });

  it('no borra lo que hay y conserva la versión que se usó más tarde', async () => {
    const base = await vaciar();
    await base.guardar(libro('viejo', { abierto: 10, avance: 0.1 }), bytes('1'));
    await base.guardar(libro('nuevo', { abierto: 50, avance: 0.5 }), bytes('2'));
    const zip = await TestBed.inject(Copia).crear();
    await base.actualizar('viejo', { abierto: 99, avance: 0.9 });
    await base.actualizar('nuevo', { abierto: 20, avance: 0.2 });
    await base.guardar(libro('otro'), bytes('3'));
    const r = await TestBed.inject(Copia).restaurar(zip);
    expect(r).toMatchObject({ nuevos: 0, actualizados: 1, iguales: 1 });
    const avances = Object.fromEntries((await base.listar()).map((l) => [l.id, l.avance]));
    expect(avances).toEqual({ viejo: 0.9, nuevo: 0.5, otro: 0 });
  });

  it('rechaza archivos ajenos sin tocar la biblioteca', async () => {
    const base = await vaciar();
    await base.guardar(libro('a'), bytes('1'));
    const copia = TestBed.inject(Copia);
    await expect(copia.restaurar(new Blob(['hola']))).rejects.toThrow(ErrorCopia);
    const z = new Empaquetador();
    z.agregar('biblioteca.json', bytes('{"app":"LectorPDF","version":9,"libros":[]}'));
    await expect(copia.restaurar(z.cerrar())).rejects.toThrow(/más nueva/);
    expect((await base.listar()).length).toBe(1);
  });

  it('saltea un libro sin archivo y trae el resto', async () => {
    await vaciar();
    const z = new Empaquetador();
    const { revision: _, ...datos } = libro('x', { titulo: 'Perdido' });
    const libros = [
      { libro: datos, imagenes: {}, archivos: {} },
      { libro: libro('y', { formato: 'papel' }), imagenes: {}, archivos: {} },
      { libro: { id: 3 } },
      null,
    ];
    z.agregar('biblioteca.json', bytes(JSON.stringify({ app: 'LectorPDF', version: 1, libros })));
    const r = await TestBed.inject(Copia).restaurar(z.cerrar());
    expect(r.nuevos).toBe(1);
    expect(r.fallidos[0]).toBe('“Perdido”');
    expect(r.fallidos.length).toBe(3);
    expect(esLibro(null)).toBe(false);
  });

  it('cuenta el resultado', () => {
    expect(contarRestaurado({ nuevos: 1, actualizados: 2, iguales: 0, fallidos: [] })).toBe(
      'Copia restaurada: 1 libro nuevo, 2 actualizados.',
    );
  });
});
