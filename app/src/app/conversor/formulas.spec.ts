import { armarBloques } from './bloques';
import { buscarFormulas, buscarGraficos } from './formulas';
import { armarPalabras, ordenarPagina } from './renglones';
import { Caracter, Dibujo, PaginaLeida, textoDe } from './tipos';

const escribir = (texto: string, x: number, y: number, extra: Partial<Caracter> = {}) =>
  [...texto].map((t, i): Caracter => {
    const tam = extra.tam ?? 10;
    const x0 = x + (i * tam) / 2;
    return {
      texto: t,
      x0,
      x1: x0 + tam / 2,
      top: y - tam,
      bottom: y,
      tam,
      negrita: false,
      cursiva: false,
      ...extra,
    };
  });
const mate = { mate: true };
const renglon = 'Un renglón de texto bastante largo para medir el margen.';
const buscar = (letras: Caracter[]) => buscarFormulas(armarPalabras(letras), 400, 10);

describe('fórmulas', () => {
  it('encuentra la que ocupa su renglón, con la fracción completa', () => {
    const [f, ...resto] = buscar([
      ...escribir(renglon, 40, 100),
      ...escribir('f(x)=', 150, 130, mate),
      ...escribir('x+1', 180, 123, mate),
      ...escribir('2a', 180, 137),
      ...escribir('(1.1)', 300, 130),
      ...escribir(renglon, 40, 160),
    ]);
    expect(resto).toEqual([]);
    expect(f.palabras!.map((w) => w.texto).sort()).toEqual(['(1.1)', '2a', 'f(x)=', 'x+1'].sort());
    expect(f.caja.top).toBeGreaterThanOrEqual(100);
    expect(f.caja.bottom).toBeLessThanOrEqual(150);
  });

  it('deja como texto los símbolos dentro de una frase, las listas y el final de un párrafo', () => {
    expect(
      buscar([
        ...escribir('Sea', 40, 100),
        ...escribir('x', 60, 100, mate),
        ...escribir('un número cualquiera del conjunto.', 70, 100),
        ...escribir('2)', 60, 113),
        ...escribir('S=1', 80, 113, mate),
        ...escribir(renglon, 40, 126),
        ...escribir('y=0.', 40, 139, mate),
        ...escribir(renglon, 40, 152),
      ]),
    ).toEqual([]);
  });

  it('x² es un exponente y no el número de una nota', () => {
    const { lineas } = ordenarPagina(
      armarPalabras([
        ...escribir('Sea', 40, 100),
        ...escribir('x', 60, 100, mate),
        ...escribir('2', 65, 95, { tam: 6 }),
        ...escribir('y', 75, 100, mate),
        ...escribir('0', 80, 102, { tam: 6 }),
        ...escribir('puntos.', 90, 100),
      ]),
      0,
      400,
      10,
    );
    const altos = lineas[0].tramos.filter((t) => t.sup || t.sub);
    expect(altos.map((t) => [t.texto.trim(), t.sup, !!t.sub, !!t.mate])).toEqual([
      ['2', true, false, true],
      ['0', false, true, false],
    ]);
  });

  it('la frase sigue después de la fórmula, en su lugar', () => {
    const { lineas } = ordenarPagina(
      armarPalabras([
        ...escribir('Se define como', 40, 100),
        ...escribir('donde h es chico.', 40, 160),
      ]),
      0,
      400,
      10,
    );
    const formula = {
      tipo: 'img' as const,
      pagina: 0,
      tramos: [],
      nivel: 0,
      tam: 0,
      formula: { ancho: 5, texto: 'f(x)' },
    };
    const bloques = armarBloques([lineas], [[{ top: 115, bloque: formula }]], 10, []);
    expect(bloques.map((b) => [b.formula?.texto ?? textoDe(b), !!b.sigue])).toEqual([
      ['Se define como', false],
      ['f(x)', false],
      ['donde h es chico.', true],
    ]);
  });
});

describe('gráficos', () => {
  const pagina = (dibujos: Dibujo[]): PaginaLeida => ({
    ancho: 400,
    alto: 600,
    caracteres: [],
    imagenes: [],
    trazos: [],
    dibujos,
  });
  const trazo = (x0: number, top: number, x1: number, bottom: number, libre = true) => ({
    x0,
    top,
    x1,
    bottom,
    libre,
  });

  it('junta los trazos de un dibujo con sus rótulos', () => {
    const p = pagina([
      trazo(100, 100, 180, 160),
      trazo(185, 100, 260, 160),
      trazo(100, 160, 260, 160),
    ]);
    const palabras = armarPalabras([
      ...escribir('U', 264, 130),
      ...escribir('Este es un renglón largo de texto común.', 40, 190),
    ]);
    const [g, ...resto] = buscarGraficos(p, palabras, 10);
    expect(resto).toEqual([]);
    expect([g.x0, g.x1]).toEqual([97, 272]);
    expect(g.bottom).toBeLessThan(180);
  });

  it('un recuadro o un subrayado no son gráficos', () => {
    expect(
      buscarGraficos(
        pagina([trazo(40, 100, 300, 200, false), trazo(40, 300, 100, 300, false)]),
        [],
        10,
      ),
    ).toEqual([]);
  });
});
