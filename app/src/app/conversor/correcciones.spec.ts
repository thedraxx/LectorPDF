import {
  abrirSignos,
  bajarFalsosTitulos,
  limpiar,
  ponerDieresis,
  repararSerie,
} from './correcciones';
import { Linea } from './tipos';

describe('correcciones del texto escaneado', () => {
  it('devuelve la ü sin tocar las palabras que no la llevan', () => {
    const casos = {
      'vergiienza.': 'vergüenza.',
      vergienzas: 'vergüenzas',
      'agiiero,': 'agüero,',
      ANTIGUEDADES: 'ANTIGÜEDADES',
      Pingiino: 'Pingüino',
      averiguen: 'averigüen',
    };
    for (const [mal, bien] of Object.entries(casos)) expect(ponerDieresis(mal)).toBe(bien);
    for (const p of [
      'guerra',
      'aguerrido',
      'averigué',
      'siguiente',
      'guiso',
      'religión',
      'agilidad',
    ])
      expect(ponerDieresis(p)).toBe(p);
  });

  it('arregla las rayas de diálogo', () => {
    expect(['-<dijo', '--dijo', '-«dijo', '—-dijo', '—QNo', '—i¡Qué'].map(limpiar)).toEqual([
      '—dijo',
      '—dijo',
      '—dijo',
      '—dijo',
      '—No',
      '—¡Qué',
    ]);
    expect(['-5', 'franco-argentino', '—McCoy'].map(limpiar)).toEqual([
      '-5',
      'franco-argentino',
      '—McCoy',
    ]);
  });

  it('abre los signos que perdieron el suyo', () => {
    expect(abrirSignos('—Estupendo! —dijo. Vamos? ¡Ya!', true)).toBe(
      '—¡Estupendo! —dijo. ¿Vamos? ¡Ya!',
    );
    expect(abrirSignos('Dijo que no.', true)).toBe('Dijo que no.');
    // sigue una frase que empezó en otro tramo: el signo puede estar ahí
    expect(abrirSignos('azul!', false)).toBe('azul!');
  });

  it('corrige un número que rompe la serie', () => {
    expect(repararSerie([1, 2, 3, 13, 14, 15])).toEqual([1, 2, 3, 13, 14, 15]);
    expect(repararSerie([12, 13, 4, 15, 16].map((n) => n - 11))).toEqual([1, 2, 3, 4, 5]);
    // la numeración que vuelve a empezar en cada hoja se respeta
    expect(repararSerie([1, 1, 2, 1, 2, 3])).toEqual([1, 1, 2, 1, 2, 3]);
  });

  it('un renglón agrandado por una llamada no es un título', () => {
    const l = (texto: string, bottom: number, tam: number, x1 = 300): Linea => ({
      tramos: [{ texto, negrita: false, cursiva: false, sup: false }],
      x0: 40,
      x1,
      top: bottom - tam,
      bottom,
      tam,
      pagina: 0,
      margen: 0,
      derecha: 0,
      banda: 0,
      columna: 0,
    });
    const hoja = [
      l('Primera parte', 20, 14, 120),
      l('El texto empieza acá y sigue', 60, 10),
      l('con una balada naniwabushi[20]. Se nota de', 73, 12),
      l('lejos que nadie la cantó', 86, 10),
      l('todavía.', 99, 10, 80),
    ];
    bajarFalsosTitulos([hoja], 10);
    expect(hoja.map((x) => x.tam)).toEqual([14, 10, 10, 10, 10]);
  });
});
