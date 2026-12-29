import { Injectable, computed, inject, signal } from '@angular/core';
import { BaseLocal } from './base-local';
import { colorDeTapa } from './color';
import { detectarFormato, leerFicha } from './formatos';
import { Libro } from './libro';
import { tituloDeArchivo } from './tapa-automatica';

/** Subirlo hace que se vuelvan a leer la tapa y el título de los libros guardados. */
const REVISION = 1;

export interface Resultado {
  agregados: number;
  avisos: string[];
}

@Injectable({ providedIn: 'root' })
export class Biblioteca {
  private readonly base = inject(BaseLocal);
  private readonly lista = signal<Libro[]>([]);
  private carga?: Promise<void>;
  readonly agregando = signal(false);
  readonly avisos = signal<string[]>([]);

  /** Los últimos leídos primero; después, los últimos agregados. */
  readonly libros = computed(() =>
    [...this.lista()].sort((a, b) => (b.abierto ?? b.agregado) - (a.abierto ?? a.agregado)),
  );

  /** Lee la base una sola vez, aunque la pidan varias pantallas. */
  cargar(): Promise<void> {
    return (this.carga ??= this.base.listar().then((l) => {
      this.lista.set(l);
      void this.ponerAlDia(l);
    }));
  }

  /** Aplica a los libros ya guardados las mejoras en la lectura de tapa y título. */
  private async ponerAlDia(libros: Libro[]): Promise<void> {
    for (const l of libros) {
      if ((l.revision ?? 0) >= REVISION) continue;
      const cambios: Partial<Libro> = { revision: REVISION };
      try {
        const datos = l.formato === 'pdf' ? await this.base.archivo(l.id) : undefined;
        const tapa = datos ? (await leerFicha(datos, 'pdf')).tapa : l.tapa;
        // una tapa elegida a mano no se toca: solo cambia la que se recupera con "Usar la original"
        if (l.tapaEditada) cambios.tapaOriginal = datos ? tapa : l.tapaOriginal;
        else if (tapa) {
          cambios.tapa = tapa;
          cambios.color = await colorDeTapa(tapa);
        }
        if (!/\s/.test(l.titulo)) cambios.titulo = tituloDeArchivo(l.titulo);
      } catch {
        // si el archivo no se puede leer, el libro queda como estaba
      }
      await this.actualizar(l.id, cambios);
    }
  }

  /** Agrega y deja los avisos a la vista en cualquier pantalla. */
  async recibir(archivos: File[]): Promise<void> {
    if (!archivos.length || this.agregando()) return;
    this.agregando.set(true);
    this.avisos.set([]);
    try {
      this.avisos.set((await this.agregar(archivos)).avisos);
    } catch {
      this.avisos.set(['El navegador no permite guardar libros. Probá fuera del modo privado.']);
    } finally {
      this.agregando.set(false);
    }
  }

  async agregar(archivos: File[]): Promise<Resultado> {
    await this.cargar();
    const res: Resultado = { agregados: 0, avisos: [] };
    for (const archivo of archivos) {
      try {
        const datos = await archivo.arrayBuffer();
        const formato = detectarFormato(datos);
        if (!formato) {
          res.avisos.push(`"${archivo.name}" no es un PDF ni un EPUB.`);
          continue;
        }
        const id = await huella(datos);
        if (this.lista().some((l) => l.id === id)) {
          res.avisos.push(`"${archivo.name}" ya está en tu biblioteca.`);
          continue;
        }
        const ficha = await leerFicha(datos, formato);
        const libro: Libro = {
          id,
          formato,
          titulo: ficha.titulo || tituloDeArchivo(archivo.name),
          autor: ficha.autor,
          tapa: ficha.tapa,
          color: ficha.tapa && (await colorDeTapa(ficha.tapa)),
          agregado: Date.now(),
          avance: 0,
          revision: REVISION,
        };
        await this.base.guardar(libro, datos);
        this.lista.update((l) => [...l, libro]);
        res.agregados++;
      } catch (e) {
        res.avisos.push(`"${archivo.name}": ${motivo(e)}`);
      }
    }
    // pide que el navegador no borre los libros cuando falte espacio
    if (res.agregados) void navigator.storage?.persist?.().catch(() => false);
    return res;
  }

  async abrir(id: string): Promise<{ libro: Libro; datos: ArrayBuffer } | null> {
    await this.cargar();
    const datos = await this.base.archivo(id);
    const libro = datos && (await this.actualizar(id, { abierto: Date.now() }));
    return libro ? { libro, datos } : null;
  }

  async actualizar(id: string, cambios: Partial<Libro>): Promise<Libro | undefined> {
    const libro = await this.base.actualizar(id, cambios);
    if (libro) this.lista.update((l) => l.map((x) => (x.id === id ? libro : x)));
    return libro;
  }

  async cambiarTapa(l: Libro, tapa: Blob): Promise<void> {
    await this.actualizar(l.id, {
      tapa,
      tapaOriginal: l.tapaEditada ? l.tapaOriginal : l.tapa,
      tapaEditada: true,
      color: (await colorDeTapa(tapa)) ?? l.color,
    });
  }

  async restaurarTapa(l: Libro): Promise<void> {
    if (!l.tapaEditada) return;
    await this.actualizar(l.id, {
      tapa: l.tapaOriginal,
      tapaOriginal: undefined,
      tapaEditada: undefined,
      color: l.tapaOriginal && (await colorDeTapa(l.tapaOriginal)),
    });
  }

  /** Guarda el EPUB con el mismo aspecto que su PDF. Reemplaza la conversión anterior, si había. */
  async agregarConversion(pdf: Libro, epub: Blob): Promise<Libro> {
    const datos = await epub.arrayBuffer();
    const { titulo, autor, tapa, tapaOriginal, tapaEditada, contratapa } = pdf;
    const { lomo, colorLomo, colorHojas, color, estante } = pdf;
    const libro: Libro = {
      ...{ titulo, autor, tapa, tapaOriginal, tapaEditada, contratapa },
      ...{ lomo, colorLomo, colorHojas, color, estante },
      id: await huella(datos),
      formato: 'epub',
      agregado: Date.now(),
      avance: 0,
      convertidoDe: pdf.id,
      revision: REVISION,
    };
    await this.base.guardar(libro, datos);
    const anteriores = this.lista().filter((l) => l.convertidoDe === pdf.id);
    this.lista.update((l) => [...l, libro]);
    for (const l of anteriores) await this.quitar(l.id);
    return libro;
  }

  async archivo(id: string): Promise<ArrayBuffer> {
    const datos = await this.base.archivo(id);
    if (!datos) throw new Error('El libro no está en la biblioteca');
    return datos;
  }

  /** Baja el archivo del libro con un nombre legible. */
  async descargar(l: Libro): Promise<void> {
    const datos = await this.base.archivo(l.id);
    if (!datos) return;
    const tipo = l.formato === 'pdf' ? 'application/pdf' : 'application/epub+zip';
    const url = URL.createObjectURL(new Blob([datos], { type: tipo }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${l.titulo.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'libro'}.${l.formato}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async quitar(id: string): Promise<void> {
    await this.base.borrar(id);
    this.lista.update((l) => l.filter((x) => x.id !== id));
  }
}

async function huella(datos: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', datos));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function motivo(e: unknown): string {
  const nombre = (e as Error | undefined)?.name;
  if (nombre === 'PasswordException') return 'tiene contraseña y todavía no se puede abrir.';
  if (nombre === 'QuotaExceededError') return 'no entra: falta espacio en el navegador.';
  return 'no se pudo leer. Puede que el archivo esté dañado.';
}
