import { ApplicationRef, Injectable, inject, signal } from '@angular/core';

/** Arranca rápido y frena suave, como las animaciones de iOS. */
const FLUIDO = 'cubic-bezier(0.32, 0.72, 0, 1)';

const quieto = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;

/** Anima un elemento. Devuelve null si la persona pidió menos movimiento. */
export function animar(el: Element, cuadros: Keyframe[], ms = 420, fija = false): Animation | null {
  if (quieto() || !el.animate) return null;
  return el.animate(cuadros, { duration: ms, easing: FLUIDO, fill: fija ? 'forwards' : 'none' });
}

/** Espera el final; una animación cancelada también cuenta como terminada. */
export const fin = (a: Animation | null) => a?.finished.catch(() => undefined);

@Injectable({ providedIn: 'root' })
export class Movimiento {
  private readonly app = inject(ApplicationRef);
  /** Libro que viaja de una pantalla a la otra. */
  readonly viaja = signal<string | null>(null);

  /** Funde el estado anterior con el nuevo. */
  fundir(cambio: () => void): void {
    if (quieto() || !document.startViewTransition) return cambio();
    const raiz = document.documentElement;
    raiz.classList.add('fundiendo');
    const t = document.startViewTransition(() => {
      cambio();
      this.app.tick();
    });
    void t.finished.catch(() => undefined).then(() => raiz.classList.remove('fundiendo'));
  }
}
