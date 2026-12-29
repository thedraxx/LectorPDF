import { Injectable, inject, signal } from '@angular/core';
import { BaseLocal } from './base-local';

/** Más de esto sin pasar de página cuenta como haber dejado el libro abierto. */
const TOPE = 180;

export function claveDia(f: Date): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`;
}

@Injectable({ providedIn: 'root' })
export class Diario {
  private readonly base = inject(BaseLocal);
  /** Segundos leídos por día. */
  readonly dias = signal<ReadonlyMap<string, number>>(new Map());

  async cargar(): Promise<void> {
    this.dias.set(await this.base.diario());
  }

  anotar(segundos: number): void {
    const s = Math.round(Math.min(TOPE, Math.max(0, segundos)));
    if (s) void this.base.sumarTiempo(claveDia(new Date()), s).catch(() => undefined);
  }
}
