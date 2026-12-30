import {
  Hoja,
  buscarAlzado,
  buscarFotos,
  buscarGuias,
  buscarRaya,
  empiezaConRaya,
  enGrises,
  tintaEn,
} from './tinta';

function hoja(ancho: number, alto: number, ...tinta: [number, number, number, number][]): Hoja {
  const grises = new Uint8Array(ancho * alto).fill(240);
  for (const [x, y, w, h] of tinta)
    for (let f = y; f < y + h; f++) grises.fill(20, f * ancho + x, f * ancho + x + w);
  return { grises, ancho, alto, umbral: 130, papel: 240 };
}

describe('tinta', () => {
  it('no confunde el ruido de una hoja en blanco con tinta', () => {
    const data = Uint8ClampedArray.from({ length: 200 * 200 * 4 }, (_, i) => 225 + ((i * 7) % 20));
    const h = enGrises({ data, width: 200, height: 200 } as ImageData);
    expect(h.umbral).toBeLessThan(200);
  });

  it('encuentra el número levantado al final de una palabra', () => {
    const h = hoja(200, 100, [20, 40, 20, 30], [44, 50, 16, 20], [64, 38, 8, 18], [75, 38, 8, 18]);
    const base = () => 70;
    const limites = { x0: 18, x1: 90 };
    expect(buscarAlzado(h, { x0: 75, x1: 83 }, limites, base, 40)).toEqual({
      x0: 64,
      x1: 83,
      top: 38,
      bottom: 55,
    });
    expect(buscarAlzado(h, { x0: 44, x1: 60 }, limites, base, 40)).toBeNull();
  });

  it('encuentra las fotos y no el texto ni la sombra del borde', () => {
    const h = hoja(800, 1300, [200, 200, 300, 250], [100, 700, 500, 200], [0, 0, 30, 1300]);
    const fotos = buscarFotos(h, [{ x0: 95, x1: 605, top: 690, bottom: 905 }]);
    expect(fotos.map((f) => [f.x0, f.top, f.x1, f.bottom])).toEqual([[200, 200, 500, 450]]);
  });

  it('encuentra las guías de puntos', () => {
    const puntos = Array.from({ length: 12 }, (_, i): [number, number, number, number] => [
      100 + i * 15,
      80,
      5,
      5,
    ]);
    const h = hoja(400, 200, [20, 50, 60, 35], [300, 50, 20, 35], ...puntos);
    const [g, ...resto] = buscarGuias(h, 40);
    expect(resto).toEqual([]);
    expect(g.x0).toBeGreaterThan(80);
    expect(g.x1).toBeLessThan(300);
  });

  it('encuentra la raya de diálogo, no una letra ni un subrayado', () => {
    // base en 70, renglón de 40
    expect(buscarRaya(hoja(200, 100, [20, 56, 28, 4]), 54, 70, 40)).toBe(20);
    expect(buscarRaya(hoja(200, 100, [20, 45, 20, 25]), 54, 70, 40)).toBeNull();
    expect(buscarRaya(hoja(200, 100, [20, 71, 28, 3]), 54, 70, 40)).toBeNull();
  });

  it('encuentra la raya que quedó dentro de la palabra', () => {
    const letra: [number, number, number, number] = [52, 40, 20, 30];
    expect(empiezaConRaya(hoja(200, 100, [20, 56, 28, 4], letra), 20, 70, 40)).toBe(true);
    expect(empiezaConRaya(hoja(200, 100, letra), 52, 70, 40)).toBe(false);
  });

  it('ajusta un recorte a su tinta', () => {
    const h = hoja(200, 100, [60, 40, 30, 20], [5, 5, 1, 1]);
    const zona = { x0: 0, x1: 200, top: 0, bottom: 100 };
    expect(tintaEn(h, zona, 2)).toEqual({ x0: 58, x1: 91, top: 38, bottom: 61 });
    expect(tintaEn(hoja(200, 100), zona, 2)).toBeNull();
  });
});
