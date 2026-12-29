import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';
import { Movimiento } from '../comun/movimiento';

export type Tema = 'claro' | 'oscuro';
const CLAVE = 'lector-pdf.preferencias';
export const LETRA = { min: 80, max: 200, paso: 10 };

@Injectable({ providedIn: 'root' })
export class Preferencias {
  private readonly movimiento = inject(Movimiento);
  readonly tema = signal<Tema>('oscuro');
  /** Tamaño de letra de los EPUB, en porcentaje. */
  readonly letra = signal(110);
  /** Libros por año. 0 es sin meta. */
  readonly meta = signal(0);

  constructor() {
    const raiz = inject(DOCUMENT).documentElement;
    const guardado = leer();
    this.tema.set(guardado.tema ?? 'oscuro');
    this.cambiarMeta(guardado.meta ?? 0);
    this.cambiarLetra((guardado.letra ?? 110) - this.letra());
    effect(() => {
      raiz.dataset['tema'] = this.tema();
      try {
        localStorage.setItem(
          CLAVE,
          JSON.stringify({ tema: this.tema(), letra: this.letra(), meta: this.meta() }),
        );
      } catch {
        // sin almacenamiento las preferencias duran lo que la pestaña
      }
    });
  }

  elegirTema(tema: Tema): void {
    if (tema === this.tema()) return;
    this.movimiento.fundir(() => this.tema.set(tema));
  }

  alternarTema(): void {
    this.elegirTema(this.tema() === 'claro' ? 'oscuro' : 'claro');
  }

  cambiarMeta(delta: number): void {
    this.meta.update((v) => Math.min(999, Math.max(0, v + delta)));
  }

  cambiarLetra(delta: number): void {
    this.letra.update((v) => Math.min(LETRA.max, Math.max(LETRA.min, v + delta)));
  }
}

function leer(): { tema?: Tema; letra?: number; meta?: number } {
  try {
    const p = JSON.parse(localStorage.getItem(CLAVE) ?? '{}');
    return {
      tema: p.tema === 'claro' || p.tema === 'oscuro' ? p.tema : undefined,
      letra: Number.isFinite(p.letra) ? p.letra : undefined,
      meta: Number.isInteger(p.meta) ? p.meta : undefined,
    };
  } catch {
    return {};
  }
}
