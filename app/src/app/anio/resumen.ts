import { claveDia } from '../datos/diario';
import { Libro } from '../datos/libro';

export interface Resumen {
  leidos: Libro[];
  promedio: number | null;
  minutos: number;
  dias: number;
}

export function resumir(
  libros: Libro[],
  diario: ReadonlyMap<string, number>,
  anio: number,
): Resumen {
  const leidos = libros
    .filter((l) => l.terminado && new Date(l.terminado).getFullYear() === anio)
    .sort((a, b) => a.terminado! - b.terminado!);
  const notas = leidos.flatMap((l) => l.puntaje ?? []);
  const dias = [...diario].filter(([d]) => d.startsWith(`${anio}-`));
  return {
    leidos,
    promedio: notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : null,
    minutos: Math.round(dias.reduce((a, [, s]) => a + s, 0) / 60),
    dias: dias.length,
  };
}

/** Los últimos 14 días, incluidos los que no tuvieron lectura. */
export function ultimosDias(
  diario: ReadonlyMap<string, number>,
  hoy: Date,
): { dia: Date; minutos: number }[] {
  return Array.from({ length: 14 }, (_, i) => {
    const dia = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 13 + i);
    return { dia, minutos: Math.round((diario.get(claveDia(dia)) ?? 0) / 60) };
  });
}
