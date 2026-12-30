import { TestBed } from '@angular/core/testing';
import { BaseLocal } from './base-local';
import { Biblioteca } from './biblioteca';
import { Libro, faltaBuscar } from './libro';
import { DocTapa, elegirTapas, esDelLibro, resumir, tituloCorto } from './tapas-abiertas';

const dazai: DocTapa = {
  key: '/works/1',
  title: 'Indigno de ser humano',
  author_name: ['太宰 治'],
  author_alternative_name: ['Dazai Osamu', 'Osamu Dazai'],
  cover_i: 13,
  editions: { docs: [{ title: 'Indigno de ser humano', cover_i: 14 }] },
};
const libro = (extra: Partial<Libro> = {}): Libro => ({
  id: 'x',
  titulo: 'x',
  autor: 'y',
  formato: 'pdf',
  agregado: 1,
  avance: 0,
  ...extra,
});

describe('tapas abiertas', () => {
  it('encuentra al autor aunque figure en otro alfabeto', () => {
    expect(elegirTapas([dazai], 'INDIGNO DE SER HUMANO', 'Dazai, Osamu')).toEqual([14, 13]);
  });

  it('no acepta otro autor, otro título ni un libro sin autor', () => {
    expect(elegirTapas([dazai], 'Indigno de ser humano', 'Juan Pérez')).toEqual([]);
    expect(elegirTapas([dazai], 'El ocaso', 'Osamu Dazai')).toEqual([]);
    expect(elegirTapas([dazai], 'Indigno de ser humano', '')).toEqual([]);
  });

  it('en una traducción usa solo la tapa de la edición', () => {
    const d: DocTapa = {
      key: '/works/2',
      title: 'The Shining',
      author_name: ['Stephen King'],
      cover_i: 1,
      editions: { docs: [{ title: 'El Resplandor (Spanish Edition)', cover_i: 2 }] },
    };
    expect(elegirTapas([d], 'El resplandor', 'Stephen King')).toEqual([2]);
  });

  it('compara títulos sin subtítulo ni serie', () => {
    expect(tituloCorto('El último deseo / La saga de Geralt de Rivia 1')).toBe('el ultimo deseo');
    expect(tituloCorto('Rayuela (novela)')).toBe('rayuela');
    expect(tituloCorto('(sic)')).toBe('sic');
  });

  it('distingue el libro de su película', () => {
    const novela = {
      title: 'El resplandor (novela)',
      extract: 'El resplandor es la tercera novela de terror de Stephen King. Tuvo una película.',
    };
    const pelicula = {
      title: 'El resplandor (película)',
      extract: 'El resplandor es una película de Kubrick basada en la novela de Stephen King.',
    };
    expect(esDelLibro(novela, 'El resplandor', 'Stephen King')).toBe(true);
    expect(esDelLibro(pelicula, 'El resplandor', 'Stephen King')).toBe(false);
    expect(esDelLibro(novela, 'El resplandor', 'Otra Persona')).toBe(false);
  });

  it('corta la sinopsis en una oración entera', () => {
    const oracion = 'Una oración de prueba con un largo parecido al de las reales, o casi. ';
    const r = resumir(oracion.repeat(12), 200);
    expect(r.length).toBeLessThanOrEqual(200);
    expect(r.endsWith('casi.')).toBe(true);
    expect(resumir('Corta.')).toBe('Corta.');
    expect(resumir('palabra '.repeat(100), 50).endsWith('palabra…')).toBe(true);
  });

  it('no vuelve a buscar lo ya buscado', () => {
    expect(faltaBuscar(libro())).toBe(true);
    expect(faltaBuscar(libro({ buscado: 5 }))).toBe(false);
    expect(faltaBuscar(libro({ autor: '' }))).toBe(false);
  });
});

describe('portada automática', () => {
  // la base simulada no clona blobs: acá solo importa cuál de las imágenes queda
  const imagen = (nombre: string) => ({ nombre }) as unknown as Blob;
  const preparar = async (extra: Partial<Libro>) => {
    const base = TestBed.inject(BaseLocal);
    for (const l of await base.listar()) await base.borrar(l.id);
    await base.guardar(
      libro({ tapa: imagen('archivo'), revision: 1, ...extra }),
      new ArrayBuffer(1),
    );
    const b = TestBed.inject(Biblioteca);
    await b.cargar();
    b.fuentes = {
      ...b.fuentes,
      tapa: async () => imagen('internet'),
      sinopsis: async () => ({ texto: 's', enlace: 'e' }),
    };
    return { b, ver: () => b.libros()[0] };
  };

  it('reemplaza la de un PDF y se puede volver a la del archivo', async () => {
    const { b, ver } = await preparar({});
    expect(await b.completar('x')).toBe(true);
    expect(ver()).toMatchObject({ tapa: imagen('internet'), sinopsis: { texto: 's' } });
    await b.restaurarTapa(ver());
    expect(ver().tapa).toEqual(imagen('archivo'));
    await b.completar('x');
    expect(ver().tapa).toEqual(imagen('archivo'));
  });

  it('respeta la de un EPUB y la puesta a mano', async () => {
    const epub = await preparar({ formato: 'epub' });
    await epub.b.completar('x');
    expect(epub.ver().tapa).toEqual(imagen('archivo'));
    TestBed.resetTestingModule();
    const mano = await preparar({ tapaEditada: true, tapa: imagen('mano') });
    await mano.b.completar('x');
    expect(mano.ver().tapa).toEqual(imagen('mano'));
  });

  it('sin conexión deja el libro como estaba y lo reintenta después', async () => {
    const { b, ver } = await preparar({});
    b.fuentes = {
      ...b.fuentes,
      tapa: () => Promise.reject(new Error('red')),
      sinopsis: () => Promise.reject(new Error('red')),
    };
    await b.completar('x');
    expect(ver().tapa).toEqual(imagen('archivo'));
    expect(faltaBuscar(ver())).toBe(true);
  });

  it('no pisa una portada elegida mientras buscaba', async () => {
    const { b, ver } = await preparar({});
    b.fuentes = {
      ...b.fuentes,
      tapa: async () => {
        await b.cambiarTapa(ver(), imagen('mano'));
        return imagen('internet');
      },
    };
    await b.completar('x');
    expect(ver().tapa).toEqual(imagen('mano'));
  });
});
