import { desempacar, empacar } from './caras';
import { Libro } from './libro';

describe('imágenes en un navegador que no guarda Blob', () => {
  it('van y vuelven sin cambios', async () => {
    const libro = {
      id: 'a',
      titulo: 'Rayuela',
      tapa: new Blob(['tapa'], { type: 'image/png' }),
      lomo: undefined,
    } as Partial<Libro>;
    const suelto = await empacar(libro);
    expect(suelto.tapa).not.toBeInstanceOf(Blob);
    const vuelta = desempacar(suelto);
    expect(vuelta.titulo).toBe('Rayuela');
    expect(vuelta.tapa!.type).toBe('image/png');
    expect(await vuelta.tapa!.text()).toBe('tapa');
  });

  it('un libro con sus Blob queda igual', () => {
    const libro = { id: 'a', tapa: new Blob(['x']) } as Partial<Libro>;
    expect(desempacar(libro)).toBe(libro);
    const sinTapa = { id: 'b' } as Partial<Libro>;
    expect(desempacar(sinTapa)).toBe(sinTapa);
  });
});
