import { Libro } from './libro';

/** Un libro ya unido con el que sobra. */
export interface Union {
  libro: Libro;
  sobra: string;
}

/**
 * Las primeras conversiones guardaban el EPUB como un libro aparte. Junta cada uno con su PDF: vale
 * la lectura más reciente, y no se pierde ni el "leído" ni el puntaje de ninguno de los dos.
 */
export function unificar(libros: Libro[]): Union[] {
  return libros.flatMap((e) => {
    const pdf = e.convertidoDe && libros.find((l) => l.id === e.convertidoDe);
    if (!pdf) return [];
    const siguioEnEpub = (e.abierto ?? 0) > (pdf.abierto ?? 0);
    const lectura: Partial<Libro> = siguioEnEpub
      ? {
          leyendoEn: 'epub',
          abierto: e.abierto,
          posicion: e.posicion,
          avance: e.avance,
          lugar: e.lugar,
          fragmentos: undefined,
        }
      : {};
    const tapa: Partial<Libro> =
      e.tapaEditada && !pdf.tapaEditada
        ? { tapa: e.tapa, tapaOriginal: pdf.tapa, tapaEditada: true, color: e.color }
        : {};
    const libro: Libro = {
      ...pdf,
      ...lectura,
      ...tapa,
      epub: e.id,
      marcas: e.marcas,
      terminado: pdf.terminado ?? e.terminado,
      leidoSinFecha: pdf.leidoSinFecha ?? e.leidoSinFecha,
      puntaje: pdf.puntaje ?? e.puntaje,
      estante: pdf.estante ?? e.estante,
      contratapa: pdf.contratapa ?? e.contratapa,
      lomo: pdf.lomo ?? e.lomo,
      colorLomo: pdf.colorLomo ?? e.colorLomo,
      colorHojas: pdf.colorHojas ?? e.colorHojas,
    };
    return [{ libro, sobra: e.id }];
  });
}
