import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { Libro } from '../datos/libro';

/** Tapa con un señalador que baja a medida que avanza la lectura. */
@Component({
  selector: 'app-tapa-libro',
  template: `
    @if (url(); as u) {
      <img [src]="u" alt="" />
    } @else {
      <span class="lisa">{{ libro().titulo }}</span>
    }
    @if (libro().avance > 0) {
      <span class="cinta" [style.height.%]="largo()"></span>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
    }
    img,
    .lisa {
      display: block;
      width: 100%;
      border-radius: 2px 4px 4px 2px;
    }
    img {
      box-shadow:
        inset 3px 0 0 #0003,
        2px 2px 0 var(--estante);
    }
    .lisa {
      aspect-ratio: 2 / 3;
      padding: 1rem;
      overflow: hidden;
      background: var(--accion);
      color: var(--sobre-accion);
      font: 600 1.05rem/1.25 var(--titulos);
      overflow-wrap: anywhere;
    }
    .cinta {
      position: absolute;
      top: -6px;
      right: 14%;
      width: 14px;
      background: var(--cinta);
      clip-path: polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - 7px), 0 100%);
    }
  `,
})
export class TapaLibro {
  readonly libro = input.required<Libro>();
  private readonly tapa = computed(() => this.libro().tapa);
  protected readonly url = signal<string | null>(null);
  protected readonly largo = computed(() => 12 + 88 * this.libro().avance);

  constructor() {
    const soltar = () => {
      if (actual) URL.revokeObjectURL(actual);
      actual = null;
    };
    let actual: string | null = null;
    effect(() => {
      const tapa = this.tapa();
      soltar();
      actual = tapa ? URL.createObjectURL(tapa) : null;
      this.url.set(actual);
    });
    inject(DestroyRef).onDestroy(soltar);
  }
}
