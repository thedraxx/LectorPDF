import JSZip from 'jszip';
import { armarBloques, quitarEncabezados } from './bloques';
import { evaluar } from './convertir';
import { escapar, escribirEpub, nivelDeCorte } from './epub';
import { buscarIndice } from './indice';
import { armarPalabras, buscarTablas, ordenarPagina } from './renglones';
import { Bloque, Caracter, Informe, Linea, textoDe } from './tipos';

const ANCHO = 400;

/** Escribe letras de 5 puntos de ancho, como lo haría una página real. */
function escribir(texto: string, x: number, y: number, extra: Partial<Caracter> = {}): Caracter[] {
  const tam = extra.tam ?? 10;
  const paso = tam / 2;
  return [...texto].map((t, i) => ({
    texto: t,
    x0: x + i * paso,
    x1: x + (i + 1) * paso,
    top: y - tam,
    bottom: y,
    tam,
    negrita: false,
    cursiva: false,
    ...extra,
  }));
}
const lineasDe = (letras: Caracter[], pagina = 0) =>
  ordenarPagina(armarPalabras(letras), pagina, ANCHO, 10).lineas;
const nuevoInforme = (): Informe => ({
  tipo: 'texto',
  paginas: 1,
  paginasColumnas: 0,
  paginasImagen: 0,
  palabras: 0,
  capitulos: 0,
  imagenes: 0,
  tablas: 0,
  formulas: 0,
  notas: 0,
  encabezados: 0,
  cortados: 0,
  rotos: 0,
  veredicto: 'bueno',
  avisos: [],
});
const p = (texto: string, extra: Partial<Bloque> = {}): Bloque => ({
  tipo: 'p',
  pagina: 0,
  nivel: 0,
  tam: 10,
  tramos: [{ texto, negrita: false, cursiva: false, sup: false }],
  ...extra,
});
const parrafos = (paginas: Linea[][]) =>
  armarBloques(
    paginas,
    paginas.map(() => []),
    10,
    [],
  ).map(textoDe);

describe('conversor', () => {
  it('reconoce superíndices y estilos dentro del renglón', () => {
    const [l] = lineasDe([
      ...escribir('un ', 40, 100),
      ...escribir('kimono', 55, 100, { cursiva: true }),
      ...escribir('[1]', 85, 96, { tam: 7 }),
      ...escribir(' azul', 96, 100),
    ]);
    expect(l.tramos.map((t) => [t.texto, t.cursiva, t.sup])).toEqual([
      ['un ', false, false],
      ['kimono', true, false],
      ['[1] ', false, true],
      ['azul', false, false],
    ]);
  });

  it('lee primero la columna izquierda entera', () => {
    const letras = Array.from({ length: 12 }, (_, i) => [
      ...escribir(`izq${i} una dos tres cuatro`, 30, 50 + i * 12),
      ...escribir(`der${i} una dos tres cuatro`, 220, 50 + i * 12),
    ]).flat();
    const { lineas, columnas } = ordenarPagina(armarPalabras(letras), 0, ANCHO, 10);
    expect(columnas).toBe(true);
    expect(lineas.map((l) => textoDe(l).split(' ')[0])).toEqual([
      ...Array.from({ length: 12 }, (_, i) => `izq${i}`),
      ...Array.from({ length: 12 }, (_, i) => `der${i}`),
    ]);
  });

  it('une guiones de corte y párrafos partidos entre páginas', () => {
    const largo = 'Texto de relleno que llega casi hasta el margen derecho del li-';
    const paginas = [
      lineasDe([
        ...escribir(largo, 40, 100),
        ...escribir('bro y sigue de largo hasta completar todo el renglón otra vez a', 40, 112),
      ]),
      lineasDe(
        [
          ...escribir('continuación en la página siguiente.', 40, 100),
          ...escribir('Otro párrafo.', 55, 112),
        ],
        1,
      ),
    ];
    expect(parrafos(paginas)).toEqual([
      'Texto de relleno que llega casi hasta el margen derecho del libro y sigue de largo hasta completar todo el renglón otra vez a continuación en la página siguiente.',
      'Otro párrafo.',
    ]);
  });

  it('quita encabezados repetidos sin comerse los títulos de capítulo', () => {
    const paginas = Array.from({ length: 6 }, (_, n) =>
      lineasDe(
        [
          ...(n % 2
            ? escribir('El faro', 150, 30)
            : escribir(`Capítulo ${n}`, 40, 40, { tam: 18 })),
          ...escribir(`Texto ${n} propio.`, 40, 200),
          ...escribir(String(n + 7), 200, 590),
        ],
        n,
      ),
    );
    expect(quitarEncabezados(paginas, Array(6).fill(600), 10)).toBe(9);
    expect(paginas.map((ls) => textoDe(ls[0]))).toEqual([
      'Capítulo 0',
      'Texto 1 propio.',
      'Capítulo 2',
      'Texto 3 propio.',
      'Capítulo 4',
      'Texto 5 propio.',
    ]);
  });

  it('arma tablas con los trazos', () => {
    const h = [50, 70, 90].map((y) => ({ x0: 40, x1: 160, top: y, bottom: y }));
    const v = [40, 100, 160].map((x) => ({ x0: x, x1: x, top: 50, bottom: 90 }));
    const caracteres = [
      ...escribir('Año', 45, 65),
      ...escribir('Libros', 105, 65),
      ...escribir('2026', 45, 85),
      ...escribir('24', 105, 85),
    ];
    const pagina = {
      ancho: ANCHO,
      alto: 600,
      caracteres,
      imagenes: [],
      dibujos: [],
      trazos: [...h, ...v],
    };
    expect(buscarTablas(pagina, armarPalabras(caracteres)).map((t) => t.filas)).toEqual([
      [
        ['Año', 'Libros'],
        ['2026', '24'],
      ],
    ]);
  });

  it('parte más abajo cuando los capítulos quedan enormes', () => {
    const h = (nivel: number) => p('Título', { tipo: 'h', nivel });
    const largo = p('palabra '.repeat(4000));
    expect(nivelDeCorte([h(1), h(2), largo, h(2), largo, h(2), largo, h(1)])).toBe(2);
    expect(nivelDeCorte([h(1), p('corto'), h(2), h(1)])).toBe(1);
  });

  it('enlaza las notas y escapa el contenido', async () => {
    const sup = (texto: string) => ({ texto, negrita: false, cursiva: false, sup: true });
    const llamada = p('Tom & Jerry <3');
    llamada.tramos.push(sup('[1]'));
    const nota = p(' Una nota. <<');
    nota.tramos.unshift(sup('[1]'));
    const informe = nuevoInforme();
    const bloques = [
      p('Uno', { tipo: 'h', nivel: 1 }),
      llamada,
      p('Notas', { tipo: 'h', nivel: 1 }),
      nota,
    ];
    // la versión de prueba del navegador no lee blobs con JSZip: se pide el contenido directo
    let zip!: JSZip;
    class Espia extends JSZip {
      constructor() {
        super();
        zip = this as unknown as JSZip;
      }
    }
    await escribirEpub(
      Espia as unknown as typeof JSZip,
      bloques,
      { titulo: 'A "B" & C', autor: '' },
      10,
      informe,
    ).catch(() => null);
    const leer = (n: string) => zip.file(`OEBPS/${n}`)!.async('string');
    expect(informe).toMatchObject({ notas: 1, capitulos: 2 });
    expect(await leer('cap001.xhtml')).toContain(
      'Tom &amp; Jerry &lt;3<a epub:type="noteref" id="r1" href="cap002.xhtml#n1"><sup>[1]</sup></a>',
    );
    expect(await leer('cap002.xhtml')).toContain(
      '<p class="n" id="n1"><a href="cap001.xhtml#r1">[1]</a> Una nota.</p>',
    );
    expect(await leer('libro.opf')).toContain('<dc:title>A &quot;B&quot; &amp; C</dc:title>');
  });

  it('saca los caracteres que XML no admite', () => {
    expect(escapar('a\x00b\ud800c 😀')).toBe('abc 😀');
  });

  it('avisa cuando los párrafos quedaron cortados', () => {
    const i = nuevoInforme();
    evaluar(
      [
        p('empieza en minúscula porque quedó cortado mal'),
        p('Este párrafo empieza bien y termina bien.'),
      ],
      i,
    );
    expect(i.veredicto).toBe('malo');
    expect(i.avisos[0]).toContain('50%');
  });

  it('separa las notas al pie sin cortar el párrafo', () => {
    const chica = { tam: 8 };
    const hoja = (n: number, letras: Caracter[]) => lineasDe(letras, n);
    const paginas = [
      hoja(0, [
        ...escribir('Un párrafo que empieza acá', 40, 100),
        ...escribir('1', 171, 95, { tam: 5 }),
        ...escribir('y sigue en la hoja que', 180, 100),
        ...escribir('1', 40, 497, { tam: 4 }),
        ...escribir('La nota va abajo', 46, 500, chica),
        ...escribir('en dos renglones.', 40, 510, chica),
      ]),
      hoja(1, escribir('viene después, sin cortes.', 40, 100)),
    ];
    const bloques = armarBloques(paginas, [[], []], 10, []);
    expect(bloques.map((b) => [textoDe(b), !!b.pie])).toEqual([
      ['Un párrafo que empieza acá1 y sigue en la hoja que viene después, sin cortes.', false],
      ['1 La nota va abajo en dos renglones.', true],
    ]);
  });

  it('enlaza notas que vuelven a empezar en cada hoja', async () => {
    const ref = (pagina: number) =>
      p('', {
        pagina,
        tramos: [
          { texto: `hoja ${pagina}`, negrita: false, cursiva: false, sup: false },
          { texto: '1', negrita: false, cursiva: false, sup: true },
        ],
      });
    const nota = (pagina: number) => p(`1 Nota de la ${pagina}`, { pagina, tam: 8, pie: true });
    const informe = nuevoInforme();
    const epub = await escribirEpub(
      JSZip,
      [ref(4), nota(4), ref(5), nota(5)],
      { titulo: 'x', autor: '' },
      10,
      informe,
    );
    const html = await (
      await JSZip.loadAsync(await epub.arrayBuffer())
    )
      .file('OEBPS/cap001.xhtml')!
      .async('string');
    expect(informe.notas).toBe(2);
    expect(html).toMatch(/hoja 5<a[^>]*#n2"/);
    expect(html).toMatch(/id="n2"><a href="cap001.xhtml#r2">1<\/a> Nota de la 5/);
    // las notas quedan al final del capítulo
    expect(html.indexOf('Nota de la 4')).toBeGreaterThan(html.indexOf('hoja 5'));
  });

  it('usa la página del índice para encontrar los capítulos', () => {
    const titulos = ['La casa', 'El viaje largo', 'Los años', 'Epílogo'];
    const paginas = [
      lineasDe(
        titulos.flatMap((t, i) => escribir(`${t} ...... ${i * 2 + 3}`, 40, 100 + i * 20)),
        0,
      ),
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
        lineasDe(
          [
            // un error de lectura no impide reconocerlo
            ...escribir(n % 2 ? titulos[(n - 1) / 2].replace('viaje', 'viaja') : 'Más', 40, 60),
            ...escribir('texto de la hoja', 40, 80),
          ],
          n,
        ),
      ),
    ];
    const r = buscarIndice(paginas)!;
    expect(r.hojas).toEqual([0]);
    expect(r.marcadores.map((m) => [m.titulo, m.pagina])).toEqual([
      ['La casa', 1],
      ['El viaja largo', 3],
      ['Los años', 5],
      ['Epílogo', 7],
    ]);
  });

  it('no toma por índice una hoja cualquiera', () => {
    const hoja = (n: number) =>
      lineasDe(
        [1, 2, 3, 4, 5].flatMap((i) => escribir(`dato número ${i} vale ${i * 7}`, 40, i * 20)),
        n,
      );
    expect(buscarIndice([0, 1, 2, 3].map(hoja))).toBeNull();
  });

  it('une "Capítulo 1" con su nombre', () => {
    const grande = { tam: 20 };
    const paginas = [
      lineasDe([
        ...escribir('Capítulo 1', 40, 60, { tam: 16 }),
        ...escribir('Derivadas', 40, 110, grande),
        ...escribir('El texto del capítulo.', 40, 160),
      ]),
      lineasDe(
        [
          ...escribir('Capítulo 2', 40, 60, { tam: 16 }),
          ...escribir('Matrices', 40, 110, grande),
          ...escribir('Más texto.', 40, 160),
        ],
        1,
      ),
    ];
    const bloques = armarBloques(paginas, [[], []], 10, []);
    expect(bloques.map((b) => [b.tipo, b.nivel, textoDe(b)])).toEqual([
      ['h', 1, 'Capítulo 1. Derivadas'],
      ['p', 0, 'El texto del capítulo.'],
      ['h', 1, 'Capítulo 2. Matrices'],
      ['p', 0, 'Más texto.'],
    ]);
  });

  it('reconoce la nota con el número pegado a la primera palabra', () => {
    const chica = { tam: 8 };
    const paginas = [
      lineasDe([
        ...escribir('Un párrafo cualquiera.', 40, 100),
        ...escribir('1', 40, 497, { tam: 4 }),
        ...escribir('Lo demostró Barrow.', 42, 500, chica),
      ]),
    ];
    const bloques = armarBloques(paginas, [[]], 10, []);
    expect(bloques.map((b) => [textoDe(b), !!b.pie])).toEqual([
      ['Un párrafo cualquiera.', false],
      ['1Lo demostró Barrow.', true],
    ]);
  });
});
