import { TestBed } from '@angular/core/testing';
import { BaseLocal } from '../datos/base-local';
import { Biblioteca } from '../datos/biblioteca';
import { LOMO, recorte } from './encuadre';

describe('recorte', () => {
  it('llena la tapa sin deformar una foto apaisada', () => {
    expect(recorte(3000, 1200, { zoom: 1, x: 0.5, y: 0.5 })).toEqual({
      x: 1100,
      y: 0,
      w: 800,
      h: 1200,
    });
  });
  it('respeta la proporción del lomo', () => {
    const r = recorte(3000, 2400, { zoom: 1, x: 0.5, y: 0.5 }, LOMO);
    expect(r).toEqual({ x: 1300, y: 0, w: 400, h: 2400 });
  });
  it('no se sale de la imagen', () => {
    expect(recorte(1000, 1500, { zoom: 2, x: 9, y: -9 })).toEqual({ x: 500, y: 0, w: 500, h: 750 });
    expect(recorte(1000, 1500, { zoom: 0.1, x: 0.5, y: 0.5 })).toMatchObject({ w: 1000, h: 1500 });
  });
});

// la base simulada no clona blobs: acá solo importa cuál de las imágenes queda
const imagen = (nombre: string) => ({ nombre }) as unknown as Blob;

it('conserva la tapa original aunque se cambie dos veces', async () => {
  const base = TestBed.inject(BaseLocal);
  const original = imagen('original');
  await base.guardar(
    { id: 't', titulo: 't', autor: '', formato: 'pdf', agregado: 1, avance: 0, tapa: original },
    new ArrayBuffer(1),
  );
  const b = TestBed.inject(Biblioteca);
  await b.cargar();
  const libro = () => b.libros().find((l) => l.id === 't')!;
  await b.cambiarTapa(libro(), imagen('uno'));
  await b.cambiarTapa(libro(), imagen('dos'));
  expect(libro().tapaEditada).toBe(true);
  expect(libro().tapa).toEqual(imagen('dos'));
  await b.restaurarTapa(libro());
  expect(libro().tapa).toEqual(original);
  expect(libro().tapaEditada).toBeUndefined();
});
