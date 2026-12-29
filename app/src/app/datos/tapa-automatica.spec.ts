import { buscarTapa, tituloDeArchivo, tituloUtil } from './tapa-automatica';

/** Hoja blanca de 120 × 160 con lo que pinte la función. */
function hoja(pinta: (x: number, y: number) => boolean, fondo = 255): Uint8ClampedArray {
  const px = new Uint8ClampedArray(120 * 160 * 4).fill(255);
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < 120; x++)
      px.fill(pinta(x, y) ? 90 : fondo, 4 * (y * 120 + x), 4 * (y * 120 + x) + 3);
  }
  return px;
}

describe('buscarTapa', () => {
  it('encuentra la imagen pegada en una hoja blanca', () => {
    const px = hoja((x, y) => x >= 25 && x < 95 && y >= 30 && y < 125);
    expect(buscarTapa(px, 120, 160)).toEqual({ x0: 25, x1: 95, top: 30, bottom: 125 });
  });
  it('no recorta una tapa que ya ocupa todo', () => {
    expect(
      buscarTapa(
        hoja(() => true),
        120,
        160,
      ),
    ).toBeNull();
  });
  it('deja como está una portadilla de texto', () => {
    expect(
      buscarTapa(
        hoja((x, y) => x > 30 && x < 90 && y > 40 && y < 110 && y % 6 < 2),
        120,
        160,
      ),
    ).toBeNull();
  });
  it('ignora una hoja en blanco y un adorno chico', () => {
    expect(
      buscarTapa(
        hoja(() => false),
        120,
        160,
      ),
    ).toBeNull();
    expect(
      buscarTapa(
        hoja((x, y) => x > 55 && x < 70 && y > 70 && y < 90),
        120,
        160,
      ),
    ).toBeNull();
  });
});

it('arma un título legible con el nombre del archivo', () => {
  expect(tituloDeArchivo('Andrzej-Sapkowski-El-último-deseo.pdf')).toBe(
    'Andrzej Sapkowski El último deseo',
  );
  expect(tituloDeArchivo('El Poder - Rhonda Byrne.PDF')).toBe('El Poder - Rhonda Byrne');
  expect(tituloDeArchivo('Diario franco-argentino_v2.epub')).toBe('Diario franco-argentino v2');
});

it('descarta los títulos que pone el programa', () => {
  expect(['Microsoft Word - tesis.doc', 'untitled', 'libro_final.indd'].map(tituloUtil)).toEqual([
    '',
    '',
    '',
  ]);
  expect(tituloUtil(' Rayuela ')).toBe('Rayuela');
});
