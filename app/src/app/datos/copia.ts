import { Injectable, inject } from '@angular/core';
import { BaseLocal } from './base-local';
import { Biblioteca } from './biblioteca';
import { claveDia } from './diario';
import { Libro } from './libro';
import { DatosPreferencias, Preferencias } from './preferencias';
import { Empaquetador, LectorZip, ZipMuyGrande, ZipRoto } from './zip';

const VERSION = 1;
const INDICE = 'biblioteca.json';
const IMAGENES = ['tapa', 'tapaOriginal', 'contratapa', 'lomo'] as const;
type Imagen = (typeof IMAGENES)[number];

interface LibroCopiado {
  libro: Omit<Libro, Imagen>;
  /** Dónde está cada imagen dentro de la copia, y de qué tipo es. */
  imagenes: Partial<Record<Imagen, { ruta: string; tipo: string }>>;
  /** Ruta de cada archivo, por su clave en la base. */
  archivos: Record<string, string>;
}

interface Indice {
  app: 'LectorPDF';
  version: number;
  creada: number;
  libros: LibroCopiado[];
  diario: Record<string, number>;
  preferencias?: Partial<DatosPreferencias>;
}

export interface Restaurado {
  nuevos: number;
  actualizados: number;
  iguales: number;
  /** Títulos que no se pudieron traer. */
  fallidos: string[];
}

/** Error con un mensaje para mostrar tal cual. */
export class ErrorCopia extends Error {}

const reciente = (l: Libro) => Math.max(l.agregado, l.abierto ?? 0, l.terminado ?? 0);

const nombreSeguro = (titulo: string) =>
  titulo
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, '') || 'libro';

/** Lo mínimo para que un libro de la copia no rompa la biblioteca. */
export function esLibro(l: unknown): l is Libro {
  const x = l as Partial<Libro> | null;
  return (
    !!x &&
    typeof x.id === 'string' &&
    x.id !== '' &&
    typeof x.titulo === 'string' &&
    typeof x.autor === 'string' &&
    ['pdf', 'epub', 'papel'].includes(x.formato as string) &&
    Number.isFinite(x.agregado) &&
    Number.isFinite(x.avance)
  );
}

@Injectable({ providedIn: 'root' })
export class Copia {
  private readonly base = inject(BaseLocal);
  private readonly biblioteca = inject(Biblioteca);
  private readonly preferencias = inject(Preferencias);

  /** Un ZIP con todo. Los libros quedan con su nombre, para poder abrirlos sin la app. */
  async crear(avance: (hechos: number, total: number) => void = () => undefined): Promise<Blob> {
    const zip = new Empaquetador();
    const libros = await this.base.listar();
    const copiados: LibroCopiado[] = [];
    try {
      for (const [i, l] of libros.entries()) {
        avance(i, libros.length);
        copiados.push(await this.copiarLibro(zip, l, i + 1));
      }
      const indice: Indice = {
        app: 'LectorPDF',
        version: VERSION,
        creada: Date.now(),
        libros: copiados,
        diario: Object.fromEntries(await this.base.diario()),
        preferencias: this.preferencias.datos(),
      };
      zip.agregar(INDICE, new TextEncoder().encode(JSON.stringify(indice)).buffer as ArrayBuffer);
    } catch (e) {
      if (e instanceof ZipMuyGrande) {
        throw new ErrorCopia('Tu biblioteca pesa más de 4 GB y no entra en una copia.');
      }
      throw e;
    }
    return zip.cerrar();
  }

  private async copiarLibro(zip: Empaquetador, l: Libro, n: number): Promise<LibroCopiado> {
    const { tapa, tapaOriginal, contratapa, lomo, ...libro } = l;
    const fotos = { tapa, tapaOriginal, contratapa, lomo };
    const copiado: LibroCopiado = { libro, imagenes: {}, archivos: {} };
    const nombre = `${String(n).padStart(3, '0')} ${nombreSeguro(l.titulo)}`;
    for (const cara of IMAGENES) {
      const foto = fotos[cara];
      if (!foto) continue;
      const ruta = `imagenes/${nombre} ${cara}.${foto.type === 'image/png' ? 'png' : 'jpg'}`;
      zip.agregar(ruta, await foto.arrayBuffer());
      copiado.imagenes[cara] = { ruta, tipo: foto.type };
    }
    const claves =
      l.formato === 'papel'
        ? []
        : [[l.id, l.formato] as const, ...(l.epub ? [[l.epub, 'epub'] as const] : [])];
    for (const [clave, formato] of claves) {
      const datos = await this.base.archivo(clave);
      if (!datos) continue;
      const ruta = `libros/${nombre}.${formato}`;
      zip.agregar(ruta, datos);
      copiado.archivos[clave] = ruta;
    }
    return copiado;
  }

  /**
   * Suma la copia a lo que hay, sin borrar nada. De un libro que está en los dos lados queda la
   * versión que se usó más tarde.
   */
  async restaurar(
    archivo: Blob,
    avance: (hechos: number, total: number) => void = () => undefined,
  ): Promise<Restaurado> {
    const { zip, indice } = await this.abrir(archivo);
    const actuales = new Map((await this.base.listar()).map((l) => [l.id, l]));
    const vacia = !actuales.size;
    const res: Restaurado = { nuevos: 0, actualizados: 0, iguales: 0, fallidos: [] };
    try {
      for (const [i, c] of indice.libros.entries()) {
        avance(i, indice.libros.length);
        if (!esLibro(c?.libro)) {
          res.fallidos.push('un libro sin datos');
          continue;
        }
        const actual = actuales.get(c.libro.id);
        if (actual && reciente(actual) >= reciente(c.libro)) {
          res.iguales++;
          continue;
        }
        try {
          await this.traerLibro(zip, c, actual);
          if (actual) res.actualizados++;
          else res.nuevos++;
        } catch (e) {
          if (!(e instanceof ZipRoto)) throw e;
          res.fallidos.push(`“${c.libro.titulo}”`);
        }
      }
      const dias = Object.entries(indice.diario ?? {}).filter(
        ([dia, s]) => /^\d{4}-\d\d-\d\d$/.test(dia) && Number.isFinite(s) && s > 0,
      );
      await this.base.unirDiario(dias);
      if (vacia && indice.preferencias) this.preferencias.aplicar(indice.preferencias);
    } catch (e) {
      if ((e as Error)?.name === 'QuotaExceededError') {
        throw new ErrorCopia(
          `Falta espacio en el navegador. Se trajeron ${res.nuevos + res.actualizados} libros de ${indice.libros.length}.`,
        );
      }
      throw e;
    } finally {
      await this.biblioteca.recargar();
    }
    return res;
  }

  private async abrir(archivo: Blob): Promise<{ zip: LectorZip; indice: Indice }> {
    const ajena = 'Ese archivo no es una copia de LectorPDF, o está dañado.';
    let zip: LectorZip;
    let indice: Indice;
    try {
      zip = await LectorZip.abrir(archivo);
      const datos = await zip.leer(INDICE);
      indice = JSON.parse(new TextDecoder().decode(datos));
    } catch {
      throw new ErrorCopia(ajena);
    }
    if (indice?.app !== 'LectorPDF' || !Array.isArray(indice.libros)) throw new ErrorCopia(ajena);
    if (indice.version > VERSION) {
      throw new ErrorCopia('Esa copia es de una versión más nueva. Recargá la página y probá.');
    }
    return { zip, indice };
  }

  private async traerLibro(zip: LectorZip, c: LibroCopiado, actual?: Libro): Promise<void> {
    const libro: Libro = { ...c.libro, epub: c.libro.epub ?? actual?.epub };
    for (const cara of IMAGENES) {
      const foto = c.imagenes?.[cara];
      const datos = foto && (await zip.leer(foto.ruta));
      if (datos) libro[cara] = new Blob([datos], { type: foto.tipo || 'image/jpeg' });
    }
    const archivos: [string, ArrayBuffer][] = [];
    for (const [clave, ruta] of Object.entries(c.archivos ?? {})) {
      const datos = await zip.leer(ruta);
      if (datos) archivos.push([clave, datos]);
    }
    const tiene = (clave: string) => archivos.some(([k]) => k === clave);
    // sin su archivo, el libro no se podría abrir
    if (libro.formato !== 'papel' && !actual && !tiene(libro.id)) throw new ZipRoto();
    if (libro.epub && libro.epub !== actual?.epub && !tiene(libro.epub)) {
      delete libro.epub;
      if (libro.leyendoEn === 'epub') delete libro.leyendoEn;
    }
    await this.base.traer(libro, archivos);
  }
}

export const nombreDeCopia = (hoy = new Date()) => `LectorPDF ${claveDia(hoy)}.zip`;
