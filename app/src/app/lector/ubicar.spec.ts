import { buscarEnDocumento, desdeElCentro, fragmentosDe, soloLetras } from './ubicar';

describe('ubicar el mismo punto en otro formato', () => {
  it('ignora lo que cambia entre un PDF y un EPUB', () => {
    expect(soloLetras('El kimo-\nno[14], aﬁlado')).toBe(soloLetras('El kimono, afilado'));
  });

  it('no guarda pedazos demasiado cortos para ser únicos', () => {
    expect(fragmentosDe('Epílogo')).toBeUndefined();
    expect(fragmentosDe('palabra '.repeat(20))).toHaveLength(3);
  });

  it('recorre primero las páginas cercanas, sin repetir ni salirse', () => {
    expect([...desdeElCentro(2, 5)]).toEqual([2, 3, 1, 4, 5]);
    expect([...desdeElCentro(5, 5)]).toEqual([5, 4, 3, 2, 1]);
  });

  it('encuentra el texto aunque esté repartido en varias etiquetas', () => {
    const raiz = document.createElement('div');
    raiz.innerHTML = '<p>1. Antes.</p><p>«Una <em>noche</em><sup>[3]</sup> de marzo</p>';
    const [r] = buscarEnDocumento(raiz, 'unanochedemarzo');
    expect([r.nodo.data, r.inicio]).toEqual(['«Una ', 1]);
    expect(buscarEnDocumento(raiz, 'otracosa')).toEqual([]);
  });
});
