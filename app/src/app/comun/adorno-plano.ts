import { Component, computed, input } from '@angular/core';
import { TipoAdorno, datosDe } from '../datos/adornos';

/** Un adorno visto de frente, a la misma escala que los libros. */
@Component({
  selector: 'app-adorno',
  template: `<img
    [src]="'adornos/' + tipo() + '.webp'"
    [alt]="datos().nombre"
    [style.height.px]="alto()"
    draggable="false"
  />`,
  styles: `
    :host {
      display: block;
    }
    img {
      display: block;
      width: auto;
      filter: drop-shadow(5px 2px 4px rgb(0 0 0 / 0.35));
    }
  `,
})
export class AdornoPlano {
  readonly tipo = input.required<TipoAdorno>();
  protected readonly datos = computed(() => datosDe(this.tipo()));
  /** Los lomos usan 8 píxeles por centímetro. */
  protected readonly alto = computed(() => Math.round(this.datos().alto * 8));
}
