import { Component, computed, input } from '@angular/core';
import { tintaSobre } from '../datos/color';
import { Libro, estaLeido } from '../datos/libro';
import { urlDeBlob } from './url-de-blob';

/** Medidas estables a partir de la huella, para que el estante no sea uniforme. */
export function medidas(l: Libro): { alto: number; grosor: number } {
  const n = parseInt(l.id.slice(0, 6), 16) || 0;
  // en los de papel el grosor sale de las páginas
  const grosor = l.paginas ? Math.min(62, Math.max(30, 24 + l.paginas / 20)) : 38 + (n % 4) * 5;
  return { alto: 158 + (n % 5) * 8, grosor };
}

@Component({
  selector: 'app-lomo-libro',
  template: `
    @if (foto(); as u) {
      <img [src]="u" alt="" draggable="false" />
    } @else {
      <span class="titulo">{{ libro().titulo }}</span>
    }
    @if (!acostado() && libro().avance > 0 && !leido()) {
      <span class="cinta"></span>
    }
  `,
  host: {
    '[style.background-color]': 'color()',
    '[style.color]': 'tinta()',
    '[style.--alto.px]': 'medida().alto',
    '[style.--grosor.px]': 'medida().grosor',
    '[class.acostado]': 'acostado()',
    '[class.con-foto]': '!!foto()',
  },
  styles: `
    :host {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      width: var(--grosor);
      height: var(--alto);
      padding: 10px 2px;
      border-radius: 3px 3px 1px 1px;
      box-shadow:
        inset 4px 0 5px -3px #fff5,
        inset -5px 0 6px -3px #0007;
    }
    .titulo {
      writing-mode: vertical-rl;
      max-height: 100%;
      font: 700 0.85rem/1.15 var(--titulos);
      /* dos renglones. Safari no sabe recortar con line-clamp un texto vertical */
      max-width: 2.3em;
      overflow: hidden;
    }
    .cinta {
      position: absolute;
      top: -13px;
      right: 7px;
      width: 9px;
      height: 14px;
      background: var(--cinta);
      clip-path: polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - 4px), 0 100%);
    }
    :host(.acostado) {
      width: calc(var(--alto) * 1.5);
      max-width: 100%;
      height: var(--grosor);
      padding: 2px 14px;
      justify-content: start;
      border-radius: 3px;
      box-shadow:
        inset 0 4px 5px -3px #fff5,
        inset 0 -5px 6px -3px #0007;
    }
    :host(.acostado) .titulo {
      writing-mode: horizontal-tb;
      max-width: 100%;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    /* las fotos se guardan en proporción 1:6 */
    :host(.con-foto) {
      width: calc(var(--alto) / 6);
      padding: 0;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: inherit;
    }
    :host(.con-foto) .cinta {
      right: 5px;
    }
    :host(.con-foto.acostado) {
      width: calc(var(--grosor) * 6);
      overflow: hidden;
    }
    :host(.acostado) img {
      position: absolute;
      top: 50%;
      left: 50%;
      width: var(--grosor);
      height: calc(var(--grosor) * 6);
      transform: translate(-50%, -50%) rotate(-90deg);
    }
  `,
})
export class LomoLibro {
  readonly libro = input.required<Libro>();
  protected readonly leido = computed(() => estaLeido(this.libro()));
  readonly acostado = input(false);
  protected readonly color = computed(
    () => this.libro().colorLomo ?? this.libro().color ?? '#1f3a5f',
  );
  protected readonly foto = urlDeBlob(computed(() => this.libro().lomo));
  protected readonly tinta = computed(() => tintaSobre(this.color()));
  protected readonly medida = computed(() => medidas(this.libro()));
}
