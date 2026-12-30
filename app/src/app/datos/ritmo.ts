import { Libro, estaLeido } from './libro';

/** Tiempo medido y cuánto del libro se avanzó en ese tiempo, de 0 a 1. */
export interface Ritmo {
  segundos: number;
  avance: number;
}

/** Página anotada en un libro en papel, con su momento. */
export type Marca = [cuando: number, pagina: number];

const DIA = 86_400_000;
/** Pasar de hoja más rápido es hojear; más lento, haber dejado el libro abierto. */
const [RAPIDO, LENTO] = [3, 180];
/** Un salto más grande no se leyó: es el índice o la barra de avance. */
const SALTO = 0.1;

/** Suma un paso de lectura al ritmo del libro, si de verdad se estaba leyendo. */
export function sumarPaso(
  ritmo: Ritmo | undefined,
  segundos: number,
  desde: number,
  hasta: number,
): Ritmo | undefined {
  const avance = hasta - desde;
  if (segundos < RAPIDO || segundos > LENTO || avance <= 0 || avance > SALTO) return ritmo;
  return {
    segundos: (ritmo?.segundos ?? 0) + segundos,
    avance: (ritmo?.avance ?? 0) + avance,
  };
}

/** Minutos que faltan para terminar. Con poca lectura medida no se arriesga un número. */
export function minutosRestantes(l: Libro, avance = l.avance): number | undefined {
  const r = l.ritmo;
  if (!r || r.segundos < 180 || r.avance < 0.02 || estaLeido(l) || avance >= 1) return undefined;
  return ((r.segundos / r.avance) * (1 - avance)) / 60;
}

/** Redondeado: es una estimación, y "2 h 37 min" parecería una medida. */
export function decirTiempo(minutos: number): string {
  if (minutos < 5) return 'menos de 5 min';
  if (minutos < 55) return `${Math.round(minutos / 5) * 5} min`;
  const medias = Math.round(minutos / 30);
  const horas = Math.floor(medias / 2);
  return medias >= 20 || medias % 2 === 0
    ? `${Math.round(minutos / 60)} h`
    : horas
      ? `${horas} h y media`
      : 'media hora';
}

/** Volver atrás corrige lo anotado: las páginas más altas ya no valen. */
export function sumarMarca(marcas: Marca[] | undefined, cuando: number, pagina: number): Marca[] {
  return [...(marcas ?? []).filter(([, p]) => p < pagina), [cuando, pagina] as Marca].slice(-30);
}

/** Páginas por día y fecha en que se terminaría un libro en papel, según lo anotado. */
export function proyectar(
  l: Libro,
  ahora = Date.now(),
): { porDia: number; termina: number } | undefined {
  if (!l.paginas || !l.anotadas?.length || estaLeido(l)) return undefined;
  // las últimas semanas dicen más que cómo venía la lectura hace meses
  const recientes = l.anotadas.filter(([t]) => ahora - t < 30 * DIA);
  const [primera, ultima] = [recientes[0], recientes.at(-1)];
  if (!primera || !ultima) return undefined;
  const dias = (ahora - primera[0]) / DIA;
  const leidas = ultima[1] - primera[1];
  if (dias < 0.75 || leidas <= 0) return undefined;
  const porDia = leidas / dias;
  const faltan = (l.paginas - ultima[1]) / porDia;
  return faltan > 0 && faltan < 365 ? { porDia, termina: ahora + faltan * DIA } : undefined;
}

const libros = (n: number) => `${n} ${n === 1 ? 'libro' : 'libros'}`;

/** Cómo viene la meta del año comparada con repartirla pareja. */
export function decirMeta(leidos: number, meta: number, hoy = new Date()): string {
  if (!meta || leidos >= meta) return '';
  const inicio = new Date(hoy.getFullYear(), 0, 1).getTime();
  const fin = new Date(hoy.getFullYear() + 1, 0, 1).getTime();
  const esperado = (meta * (hoy.getTime() - inicio)) / (fin - inicio);
  const diferencia = Math.trunc(leidos - esperado);
  const vas =
    diferencia > 0
      ? `Vas ${libros(diferencia)} por delante.`
      : diferencia < 0
        ? `Vas ${libros(-diferencia)} por detrás.`
        : 'Vas al día.';
  const cada = Math.floor((fin - hoy.getTime()) / DIA / (meta - leidos));
  return cada >= 1 ? `${vas} Llegás con uno cada ${cada === 1 ? 'día' : `${cada} días`}.` : vas;
}
