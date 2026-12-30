import { TestBed } from '@angular/core/testing';
import { BaseLocal } from '../datos/base-local';
import { Biblioteca } from '../datos/biblioteca';
import { Libro } from '../datos/libro';
import { Subrayado, aMarkdown, enOrden } from '../datos/subrayados';
import {
  caracteresHasta,
  conPalabrasEnteras,
  marcoDe,
  rangoDelTexto,
  rangoEntre,
  textoDeRango,
} from './marcar';

const armar = (html: string) => {
  const d = document.createElement('div');
  d.innerHTML = html;
  document.body.replaceChildren(d);
  return d;
};
const s = (id: string, extra: Partial<Subrayado> = {}): Subrayado => ({
  id,
  texto: id,
  color: 'amarillo',
  creado: 1,
  avance: 0,
  lugar: '',
  ...extra,
});

describe('marcar texto', () => {
  const PDF =
    '<span>Vi tres foto</span><span>grafías de aquel</span><br><span>hom-</span><br><span>bre extraño</span>';

  it('va y vuelve entre un rango y sus caracteres', () => {
    const raiz = armar(PDF);
    const r = rangoEntre(raiz, 3, 20)!;
    expect(r.toString()).toBe('tres fotografías ');
    expect(caracteresHasta(raiz, r.startContainer, r.startOffset)).toBe(3);
    expect(caracteresHasta(raiz, r.endContainer, r.endOffset)).toBe(20);
    expect(rangoEntre(raiz, 12, 15)!.startContainer.nodeValue).toBe('grafías de aquel');
    expect(rangoEntre(raiz, 5, 999)).toBeNull();
  });

  it('lee un pasaje como se ve, sin cortes de renglón', () => {
    const raiz = armar(PDF);
    expect(textoDeRango(rangoEntre(raiz, 0, 43)!)).toBe(
      'Vi tres fotografías de aquel hombre extraño',
    );
    const dos = armar('<p>Uno <i>dos</i>.</p>\n<p>Tres</p>');
    const r = document.createRange();
    r.selectNodeContents(dos);
    expect(textoDeRango(r)).toBe('Uno dos. Tres');
  });

  it('encuentra el mismo pasaje en el otro formato', () => {
    const epub = armar('<p>Antes. Vi tres <b>fotografías</b> de aquel hombre extraño, dijo.</p>');
    const r = rangoDelTexto(epub, 'Vi tres foto- grafías de aquel hombre extraño')!;
    expect(r.toString()).toBe('Vi tres fotografías de aquel hombre extraño');
    expect(rangoDelTexto(epub, 'aquel')).toBeNull();
    expect(rangoDelTexto(epub, 'un texto que no aparece en el libro')).toBeNull();
  });

  it('completa las palabras a medias', () => {
    const raiz = armar('<p>Cuando eché una mirada, vi.</p>');
    const palabras = (a: number, b: number) =>
      conPalabrasEnteras(rangoEntre(raiz, a, b)!).toString();
    expect(palabras(5, 14)).toBe('Cuando eché una');
    expect(palabras(7, 11)).toBe('eché');
    expect(palabras(6, 23)).toBe(' eché una mirada,');
  });

  it('ignora la parte que quedó en otra hoja', () => {
    const rect = (x: number, y: number) => new DOMRect(x, y, 50, 10);
    const ventana = { left: 0, right: 100, top: 0, bottom: 100 };
    expect(marcoDe([rect(10, 20), rect(20, 40), rect(500, 0)], ventana)).toEqual({
      left: 10,
      right: 70,
      top: 20,
      bottom: 50,
    });
    expect(marcoDe([rect(500, 0)], ventana)).toBeNull();
  });
});

describe('subrayados', () => {
  it('se ordenan por lugar y se exportan', () => {
    const l = [s('b', { avance: 0.5, lugar: 'Página 50 de 97' }), s('a', { nota: 'Mi idea' })];
    expect(enOrden(l).map((x) => x.id)).toEqual(['a', 'b']);
    expect(aMarkdown({ titulo: 'T', autor: 'A', subrayados: l } as Libro)).toBe(
      '# T\n\nA\n\n> a\n\nMi idea\n\n> b\n\n*Página 50*\n',
    );
  });

  it('se guardan sin pisar la posición de lectura', async () => {
    const base = TestBed.inject(BaseLocal);
    for (const l of await base.listar()) await base.borrar(l.id);
    await base.guardarFicha({
      id: 'x',
      titulo: 'x',
      autor: '',
      formato: 'papel',
      agregado: 1,
      avance: 0,
      revision: 1,
    });
    const b = TestBed.inject(Biblioteca);
    await b.cargar();
    await Promise.all([
      b.cambiarSubrayados('x', (l) => [...l, s('1')]),
      b.actualizar('x', { posicion: '9' }),
      b.cambiarSubrayados('x', (l) => [...l, s('2')]),
    ]);
    const [l] = await base.listar();
    expect([l.posicion, l.subrayados?.map((x) => x.id)]).toEqual(['9', ['1', '2']]);
    expect(b.libros()[0].subrayados).toHaveLength(2);
  });
});
