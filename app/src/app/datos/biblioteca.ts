import { Injectable, computed, inject, signal } from '@angular/core';
import { BaseLocal } from './base-local';
import { colorDeTapa } from './color';
import { detectarFormato, leerFicha } from './formatos';
import { Libro } from './libro';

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
      void this.completarColores(l);
    }));
  }

  /** Los libros guardados antes de que existieran los lomos no tienen color. */
  private async completarColores(libros: Libro[]): Promise<void> {
    for (const l of libros) {
      const color = !l.color && l.tapa ? await colorDeTapa(l.tapa) : undefined;
      if (color) await this.actualizar(l.id, { color });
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
          titulo: ficha.titulo || archivo.name.replace(/\.(pdf|epub)$/i, ''),
          autor: ficha.autor,
          tapa: ficha.tapa,
          color: ficha.tapa && (await colorDeTapa(ficha.tapa)),
          agregado: Date.now(),
          avance: 0,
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
