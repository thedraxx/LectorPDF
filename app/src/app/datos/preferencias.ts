import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';

export type Tema = 'claro' | 'oscuro';
const CLAVE = 'lector-pdf.preferencias';
export const LETRA = { min: 80, max: 200, paso: 10 };

@Injectable({ providedIn: 'root' })
export class Preferencias {
  readonly tema = signal<Tema>('claro');
  /** Tamaño de letra de los EPUB, en porcentaje. */
  readonly letra = signal(110);

  constructor() {
    const raiz = inject(DOCUMENT).documentElement;
    const guardado = leer();
    const oscuro = globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches;
    this.tema.set(guardado.tema ?? (oscuro ? 'oscuro' : 'claro'));
    this.cambiarLetra((guardado.letra ?? 110) - this.letra());
    effect(() => {
      raiz.dataset['tema'] = this.tema();
      try {
        localStorage.setItem(CLAVE, JSON.stringify({ tema: this.tema(), letra: this.letra() }));
      } catch {
        // sin almacenamiento las preferencias duran lo que la pestaña
      }
    });
  }

  alternarTema(): void {
    this.tema.update((t) => (t === 'claro' ? 'oscuro' : 'claro'));
  }

  cambiarLetra(delta: number): void {
    this.letra.update((v) => Math.min(LETRA.max, Math.max(LETRA.min, v + delta)));
  }
}

function leer(): { tema?: Tema; letra?: number } {
  try {
    const p = JSON.parse(localStorage.getItem(CLAVE) ?? '{}');
    return {
      tema: p.tema === 'claro' || p.tema === 'oscuro' ? p.tema : undefined,
      letra: Number.isFinite(p.letra) ? p.letra : undefined,
    };
  } catch {
    return {};
  }
}
