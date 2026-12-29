import { Trozo, esMarca, limpiarNota, marcaInicial, notaEnPagina } from './notas';

const t = (texto: string, y: number, x = 50, alto = 10): Trozo => ({ texto, x, y, alto });

describe('notas al pie', () => {
  it('reconoce las marcas y no el texto común', () => {
    expect(['[14]', '3', '(2)', '*', '†'].every(esMarca)).toBe(true);
    expect(['<<', 'Capítulo 3', '', '12345', 'ver nota'].some(esMarca)).toBe(false);
  });
  it('separa la marca de la frase que sigue', () => {
    expect(['[12]. A la mañana', '[22]!', '7, dijo', '20261', 'hola'].map(marcaInicial)).toEqual([
      '[12]',
      '[22]',
      '7',
      null,
      null,
    ]);
  });
  it('separa una nota de la siguiente y del pie de página', () => {
    const pagina = [
      t('[14]', 730, 50, 7),
      t('Pescado crudo cortado en fi-', 726, 70),
      t('nas lonchas. <<', 712),
      t('[15]', 700, 50, 7),
      t('Sardinas prensadas. <<', 696, 70),
      t('www.sitio.com', 20, 200),
    ];
    expect(notaEnPagina(pagina, '[14]', 740)).toBe('Pescado crudo cortado en finas lonchas.');
    expect(notaEnPagina(pagina, '[15]', null)).toBe('Sardinas prensadas.');
    expect(notaEnPagina(pagina, '[99]', 740)).toBe('');
  });
  it('no corta la nota en un renglón que empieza con un número', () => {
    expect(notaEnPagina([t('[1] Se fundó en', 100), t('1868 en Tokio.', 88)], '[1]', null)).toBe(
      'Se fundó en 1868 en Tokio.',
    );
  });
  it('limpia la marca y la flecha para volver', () => {
    expect(limpiarNota(' 7. Texto  de la nota ↩ ', '7')).toBe('Texto de la nota');
  });
});
