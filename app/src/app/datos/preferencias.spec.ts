import { TestBed } from '@angular/core/testing';
import { Preferencias } from './preferencias';

const CLAVE = 'lector-pdf.preferencias';
const abrir = (guardadas?: object) => {
  localStorage.clear();
  if (guardadas) localStorage.setItem(CLAVE, JSON.stringify(guardadas));
  TestBed.resetTestingModule();
  const p = TestBed.inject(Preferencias);
  TestBed.tick();
  return p;
};
const tipos = (p: Preferencias) => p.adornos().map((a) => a.tipo);

describe('mueble de entrada', () => {
  afterEach(() => localStorage.clear());

  it('viene de nogal, con lámpara y planta', () => {
    const p = abrir();
    expect(p.material()).toBe('nogal');
    expect(tipos(p)).toEqual(['lampara', 'planta']);
  });

  it('respeta lo que ya se había elegido', () => {
    const p = abrir({ material: 'verde', adornos: [{ id: 'a', tipo: 'gato', en: 'leido', n: 0 }] });
    expect(p.material()).toBe('verde');
    expect(tipos(p)).toEqual(['gato']);
    const liso = { id: 'a', tipo: 'taza', en: 'leido', n: 0 };
    expect(abrir({ material: 'liso', adornos: [liso] }).material()).toBe('liso');
  });

  it('pasa una sola vez: lo que se saca no vuelve', () => {
    const p = abrir();
    p.adornos.set([]);
    p.material.set('liso');
    TestBed.tick();
    const otra = abrir(JSON.parse(localStorage.getItem(CLAVE)!));
    expect(otra.material()).toBe('liso');
    expect(otra.adornos()).toEqual([]);
  });
});
