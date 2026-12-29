import { Component, computed, input } from '@angular/core';
import { tintaSobre } from '../datos/color';
import { Libro } from '../datos/libro';
import { urlDeBlob } from './url-de-blob';

/** Tapa con un señalador que baja a medida que avanza la lectura. */
@Component({
  selector: 'app-tapa-libro',
  template: `
    @if (url(); as u) {
      <img [src]="u" alt="" />
    } @else {
      <span class="lisa" [style.background]="libro().color" [style.color]="tinta()">
        {{ libro().titulo }}<small>{{ libro().autor }}</small>
      </span>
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
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      aspect-ratio: 2 / 3;
      padding: 1rem;
      overflow: hidden;
      background: var(--accion);
      color: var(--sobre-accion);
      font: 600 1.05rem/1.25 var(--titulos);
      overflow-wrap: anywhere;
    }
    small {
      font-size: 0.75em;
      font-weight: 400;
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
  protected readonly tinta = computed(() => {
    const color = this.libro().color;
    return color ? tintaSobre(color) : null;
  });
  protected readonly url = urlDeBlob(computed(() => this.libro().tapa));
  protected readonly largo = computed(() => 12 + 88 * this.libro().avance);
}
