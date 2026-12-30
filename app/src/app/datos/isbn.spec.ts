import { leerIsbn, leerPorIsbn, ordenarTitulo } from './isbn';

describe('isbn', () => {
  it('valida el dígito de control', () => {
    expect(leerIsbn('978-84-9889-037-2')).toBe('9788498890372');
    expect(leerIsbn('9788498890373')).toBeUndefined();
    expect(leerIsbn('7790070410120')).toBeUndefined();
    expect(leerIsbn('')).toBeUndefined();
  });

  it('convierte los de 10 cifras', () => {
    expect(leerIsbn('84-9889-037-3')).toBe('9788498890372');
    expect(leerIsbn('080442957x')).toBe('9780804429573');
    expect(leerIsbn('8498890374')).toBeUndefined();
  });

  it('limpia el título de la edición', () => {
    const titulo = (t: string) => ordenarTitulo(t).titulo;
    expect(titulo('Cien años de soledad. - 4. edición')).toBe('Cien años de soledad');
    expect(titulo('El ultimo deseo / La saga de Geralt de Rivia 1')).toBe('El ultimo deseo');
    expect(titulo('CINCUENTA SOMBRAS LIBERADAS')).toBe('Cincuenta sombras liberadas');
    expect(titulo('It')).toBe('It');
    expect(titulo('1984')).toBe('1984');
    expect(ordenarTitulo('La hierba (La torre oscura, #1)').saga?.nombre).toBe('La torre oscura');
  });

  it('usa los datos de la edición y un nombre legible', () => {
    const l = leerPorIsbn(
      {
        key: 'k',
        title: '人間失格',
        author_name: ['太宰 治'],
        author_alternative_name: ['太宰治', 'Osamu Dazai'],
        cover_i: 1,
        editions: { docs: [{ title: 'Indigno de ser humano', cover_i: 2 }] },
      },
      128,
    );
    expect(l).toMatchObject({
      titulo: 'Indigno de ser humano',
      autor: 'Osamu Dazai',
      paginas: 128,
      tapa: 2,
    });
    expect(leerPorIsbn({ key: 'k', title: 'X' }, 'muchas')).toMatchObject({
      autor: '',
      paginas: undefined,
      tapa: undefined,
    });
  });
});
