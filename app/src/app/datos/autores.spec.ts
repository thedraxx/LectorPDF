import {
  Declaraciones,
  elegirClaves,
  epoca,
  esEscritor,
  leerFecha,
  leerObras,
  limpiarBio,
  mismoAutor,
  nombraA,
  nombreDerecho,
} from './autores';

const d = (id: string, rank: 'preferred' | 'normal' = 'normal') => ({
  rank,
  mainsnak: { datavalue: { value: { id } } },
});
const fecha = (time: string, precision: number): Declaraciones => ({
  P569: [{ rank: 'normal', mainsnak: { datavalue: { value: { time, precision } } } }],
});

describe('autores', () => {
  it('reconoce el mismo nombre con otro orden, tildes o mayúsculas', () => {
    expect(nombreDerecho('García Márquez, Gabriel')).toBe('Gabriel García Márquez');
    expect(mismoAutor('GARCIA MARQUEZ, Gabriel', 'Gabriel García Márquez')).toBe(true);
    expect(mismoAutor('Stephen King', 'Owen King')).toBe(false);
  });

  it('acepta solo artículos que nombran al autor', () => {
    expect(nombraA('Borges', 'Jorge Luis Borges')).toBe(true);
    expect(nombraA('J. K. Rowling', 'J. K. Rowling')).toBe(true);
    expect(nombraA('Stephen King', 'Owen King')).toBe(false);
    expect(nombraA('', 'Owen King')).toBe(false);
  });

  it('distingue escritores de otras personas y de personajes', () => {
    expect(esEscritor({ P31: [d('Q5')], P106: [d('Q33999', 'preferred'), d('Q36180')] })).toBe(
      true,
    );
    expect(esEscritor({ P31: [d('Q5')], P106: [d('Q33999')] })).toBe(false);
    expect(esEscritor({ P31: [d('Q15632617')], P106: [d('Q36180')] })).toBe(false);
    const filosofo = { P31: [d('Q5')], P106: [d('Q4964182')] };
    expect([esEscritor(filosofo), esEscritor(filosofo, true)]).toEqual([false, true]);
  });

  it('calcula la edad antes y después del cumpleaños', () => {
    const king = leerFecha(fecha('+1947-09-21T00:00:00Z', 11), 'P569');
    expect(epoca(king, undefined, new Date(2026, 8, 20))).toBe('78 años');
    expect(epoca(king, undefined, new Date(2026, 8, 21))).toBe('79 años');
  });

  it('no inventa datos cuando la fecha es incompleta', () => {
    const anio = leerFecha(fecha('+1970-00-00T00:00:00Z', 9), 'P569');
    expect(epoca(anio)).toBe('Nació en 1970');
    expect(leerFecha(fecha('+1300-00-00T00:00:00Z', 7), 'P569')).toBeUndefined();
    expect(epoca({ anio: 1800, mes: 1, dia: 1 })).toBe('Nació en 1800');
    expect(epoca({ anio: -70 }, { anio: -19 })).toBe('70 a. C. a 19 a. C.');
    expect(epoca()).toBe('');
  });

  it('limpia los restos de plantillas de la biografía', () => {
    expect(
      limpiarBio('Stephen King (pronunciación: /ˈstiːvən/) (Portland, 1947) es un escritor.'),
    ).toBe('Stephen King (Portland, 1947) es un escritor.');
    expect(limpiarBio('Vendió millones,\u200by fue adaptado.\u200b')).toBe(
      'Vendió millones, y fue adaptado.',
    );
    expect(limpiarBio('Dazai (太宰 治, Dazai Osamu?,  Kanagi, 1909)')).toBe(
      'Dazai (太宰 治, Dazai Osamu, Kanagi, 1909)',
    );
  });

  it('reconoce la ficha del autor en su alfabeto', () => {
    const claves = elegirClaves(
      [
        { key: 'A', name: 'Osamu Dazai', work_count: 11 },
        { key: 'B', name: 'Osamu Dazai and Donald Keene' },
        { key: 'C', name: '太宰 治', alternate_names: ['Dazai Osamu'], work_count: 416 },
      ],
      'Osamu Dazai',
    );
    expect(claves).toEqual(['C', 'A']);
    const doc = { key: 'k', title: 'Ocaso', author_key: ['C'], author_name: ['太宰 治'] };
    expect(leerObras([doc], 'Osamu Dazai', claves).map((o) => o.titulo)).toEqual(['Ocaso']);
    expect(leerObras([doc], 'Osamu Dazai')).toEqual([]);
  });

  it('usa el título en español y descarta repetidos y antologías', () => {
    const doc = (title: string, autor: string, edicion?: string, idioma = 'spa') => ({
      key: title,
      title,
      author_name: [autor],
      cover_i: 1,
      editions: edicion
        ? { docs: [{ title: edicion, language: [idioma], cover_i: 2 }] }
        : undefined,
    });
    const obras = leerObras(
      [
        doc('The Shining', 'Stephen King', 'EL RESPLANDOR'),
        doc('El resplandor', 'Stephen King'),
        doc('Cujo', 'Stephen King', 'Cujo (en)', 'eng'),
        doc('Antología', 'Otra Persona'),
      ],
      'Stephen King',
    );
    expect(obras.map((o) => [o.titulo, o.tapa])).toEqual([
      ['El resplandor', 2],
      ['Cujo', 1],
    ]);
  });
});
