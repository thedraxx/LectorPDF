import { Component, computed, input } from '@angular/core';

const TRAZOS = {
  volver: 'M15 5l-7 7 7 7',
  avanzar: 'M9 5l7 7-7 7',
  indice: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  notas: 'M14.5 4.5l5 5L8 21H3v-5zM12 7l5 5',
  luna: 'M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z',
  sol: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
};

@Component({
  selector: 'app-icono',
  template: `<svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="trazo()" /></svg>`,
  styles: `
    :host {
      display: inline-flex;
    }
    svg {
      width: 1.35rem;
      height: 1.35rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icono {
  readonly nombre = input.required<keyof typeof TRAZOS>();
  protected readonly trazo = computed(() => TRAZOS[this.nombre()]);
}
