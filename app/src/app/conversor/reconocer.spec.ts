import type { Block } from 'tesseract.js';
import { alinear, emparejar, palabrasDe } from './reconocer';
import { armarLineas } from './renglones';
import { textoDe } from './tipos';

/** Un renglón como lo entrega el reconocedor, en una hoja de 400 × 600 vista al doble. */
const renglon = (
  texto: string,
  y: number,
  { x = 100, giro = 0, confianza = 90, alto = 26 } = {},
) => {
  let x0 = x;
  const words = texto.split(' ').map((text) => {
    const x1 = x0 + text.length * 14;
    const w = { text, confidence: 90, bbox: { x0, x1, y0: y - 20, y1: y } };
    x0 = x1 + 2;
    return w;
  });
  const fin = words[words.length - 1].bbox.x1;
  return {
    words,
    text: texto,
    confidence: confianza,
    bbox: { x0: x, x1: fin, y0: y - 20, y1: y },
    baseline: { x0: x, x1: fin, y0: y + giro * x, y1: y + giro * fin },
    rowAttributes: { rowHeight: alto, ascenders: 6, descenders: -6 },
  };
};
const leer = (...lineas: ReturnType<typeof renglon>[]) =>
  palabrasDe([{ paragraphs: [{ lines: lineas }] }] as unknown as Block[], 2, 400, 600);
const texto = (p: ReturnType<typeof leer>) => armarLineas(p, 0, 13).map(textoDe);

describe('texto reconocido', () => {
  it('separa las palabras aunque estén casi pegadas', () => {
    expect(texto(leer(renglon('poniéndose a llover', 100)))).toEqual(['poniéndose a llover']);
  });

  it('arregla la raya de diálogo', () => {
    const p = leer(
      renglon('— ¿Qué pasa?', 100),
      renglon('—i¡Qué barbaridad!', 140),
      renglon('—dMira eso...', 180),
      renglon('—dijo él', 220),
    );
    expect(texto(p)).toEqual(['—¿Qué pasa?', '—¡Qué barbaridad!', '—Mira eso…', '—dijo él']);
  });

  it('descarta las manchas', () => {
    expect(texto(leer(renglon('YMs | 4y', 100, { confianza: 40 })))).toEqual([]);
    const buenos = [100, 140, 180].map((y) => renglon('un renglón claro', y));
    expect(texto(leer(...buenos, renglon('—¿Para qué?', 220, { confianza: 40 })))[3]).toBe(
      '—¿Para qué?',
    );
  });

  it('endereza una hoja torcida', () => {
    const largo = 'un renglón bastante largo para medir';
    const p = leer(...[100, 600, 1100].map((y) => renglon(largo, y, { giro: 0.02 })));
    const inicios = p.filter((w) => w.texto === 'un').map((w) => w.x0);
    expect(inicios[1] - inicios[0]).toBeCloseTo(5, 0);
    const bases = new Set(p.slice(0, 6).map((w) => w.bottom));
    expect(bases.size).toBe(1);
  });

  it('empareja el tamaño del cuerpo y respeta los títulos', () => {
    const p = leer(
      renglon('texto común del libro', 100),
      renglon('texto apenas menor', 140, { alto: 24 }),
      renglon('Título', 200, { alto: 32 }),
    );
    expect(emparejar([p])).toBe(13);
    expect([...new Set(p.map((w) => w.tam))]).toEqual([13, 16]);
  });

  it('lleva todas las hojas al mismo margen', () => {
    const hoja = (x: number) =>
      armarLineas(
        leer(...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => renglon('hola', i * 40, { x }))),
        0,
        13,
      );
    const hojas = [hoja(100), hoja(100), hoja(132)];
    alinear(hojas);
    expect(new Set(hojas.flat().map((l) => Math.round(l.x0))).size).toBe(1);
  });
});
