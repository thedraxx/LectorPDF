import { Component, ElementRef, computed, inject, input, signal } from '@angular/core';
import { LomoLibro } from '../comun/lomo-libro';
import { TapaLibro } from '../comun/tapa-libro';
import { urlDeBlob } from '../comun/url-de-blob';
import { tintaSobre } from '../datos/color';
import { Libro } from '../datos/libro';

export type Cara = 'tapa' | 'contratapa' | 'lomo' | 'hojas';
export const HOJAS = '#e9e7e1';

/** Libro que se gira arrastrando. Es decorativo: los datos están en la ficha. */
@Component({
  selector: 'app-libro-3d',
  imports: [TapaLibro, LomoLibro],
  template: `
    <div
      class="cuerpo"
      [class.suelto]="!agarrado()"
      [style.transform]="'rotateX(' + x() + 'deg) rotateY(' + y() + 'deg)'"
    >
      <div class="cara tapa"><app-tapa-libro [libro]="libro()" /></div>
      <div class="cara atras" [style.background]="fondo()">
        @if (contratapa(); as u) {
          <img [src]="u" alt="" draggable="false" />
        } @else {
          <div class="texto" [style.color]="tinta()">
            <strong>{{ libro().titulo }}</strong>
            @if (libro().sinopsis; as s) {
              <p>{{ s.texto }}</p>
              <small>Texto de Wikipedia, CC BY-SA</small>
            } @else {
              <small>{{ libro().autor }}</small>
            }
          </div>
        }
      </div>
      <div class="cara lomo"><app-lomo-libro [libro]="libro()" /></div>
      <div class="cara hojas"></div>
      <div class="cara arriba"></div>
      <div class="cara abajo"></div>
    </div>
  `,
  host: {
    'aria-hidden': 'true',
    '[style.--hojas]': 'libro().colorHojas ?? hojas',
    '[class.con-lomo]': '!!libro().lomo',
    '(pointerdown)': 'agarrar($event)',
    '(pointermove)': 'girar($event)',
    '(pointerup)': 'soltar()',
    '(pointercancel)': 'agarrado.set(false)',
  },
  styles: `
    :host {
      view-transition-name: libro;
      --w: min(250px, 56vw);
      --h: calc(var(--w) * 1.5);
      --d: 44px;
      display: grid;
      place-items: center;
      height: calc(var(--h) + 70px);
      perspective: 1100px;
      touch-action: pan-y;
      cursor: grab;
      user-select: none;
    }
    :host(.con-lomo) {
      --d: calc(var(--h) / 6);
    }
    .cuerpo {
      --corte: color-mix(in srgb, var(--hojas) 86%, #000);
      position: relative;
      width: var(--w);
      height: var(--h);
      transform-style: preserve-3d;
    }
    .suelto {
      transition: transform 0.9s var(--fluido);
    }
    .atras img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .texto {
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
      height: 100%;
      padding: calc(var(--w) * 0.08);
      /* sigue el tamaño del libro: el texto completo está en la ficha */
      font: calc(var(--w) * 0.049) / 1.4 var(--titulos);
      overflow-wrap: anywhere;
    }
    .texto strong {
      display: -webkit-box;
      flex: none;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      font-size: 1.35em;
      line-height: 1.2;
    }
    .texto p {
      display: -webkit-box;
      flex: none;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 14;
    }
    .texto small {
      margin-top: auto;
      font-size: 0.85em;
    }
    .cara {
      position: absolute;
      top: 50%;
      left: 50%;
      overflow: hidden;
      backface-visibility: hidden;
      translate: -50% -50%;
    }
    .tapa,
    .atras {
      width: var(--w);
      height: var(--h);
    }
    .tapa {
      transform: translateZ(calc(var(--d) / 2));
      background: var(--accion);
    }
    .tapa ::ng-deep :is(img, .lisa) {
      width: var(--w);
      height: var(--h);
      object-fit: cover;
      border-radius: 0;
      box-shadow: none;
    }
    .atras {
      transform: rotateY(180deg) translateZ(calc(var(--d) / 2));
    }
    .lomo,
    .hojas {
      width: var(--d);
      height: var(--h);
    }
    .lomo {
      transform: rotateY(-90deg) translateZ(calc(var(--w) / 2));
    }
    .lomo app-lomo-libro {
      width: 100%;
      height: 100%;
      border-radius: 0;
    }
    .lomo ::ng-deep .titulo {
      font-size: 1.1rem;
    }
    .lomo ::ng-deep .cinta {
      display: none;
    }
    .hojas,
    .arriba,
    .abajo {
      background: repeating-linear-gradient(90deg, var(--hojas) 0 2px, var(--corte) 2px 3px);
    }
    .hojas {
      transform: rotateY(90deg) translateZ(calc(var(--w) / 2 - 3px));
    }
    .arriba,
    .abajo {
      width: var(--w);
      height: var(--d);
      background: repeating-linear-gradient(var(--hojas) 0 2px, var(--corte) 2px 3px);
    }
    .arriba {
      transform: rotateX(90deg) translateZ(calc(var(--h) / 2 - 3px));
    }
    .abajo {
      transform: rotateX(-90deg) translateZ(calc(var(--h) / 2 - 3px));
    }
  `,
})
export class Libro3d {
  readonly libro = input.required<Libro>();
  protected readonly hojas = HOJAS;
  private impulso = 0;
  protected readonly x = signal(-6);
  protected readonly y = signal(30);
  protected readonly agarrado = signal(false);
  protected readonly fondo = computed(
    () => this.libro().colorLomo ?? this.libro().color ?? '#1f3a5f',
  );
  protected readonly tinta = computed(() => tintaSobre(this.fondo()));
  protected readonly contratapa = urlDeBlob(computed(() => this.libro().contratapa));
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  mostrar(cara: Cara): void {
    this.x.set(-6);
    this.y.set({ tapa: 30, lomo: 65, contratapa: 210, hojas: -60 }[cara]);
  }

  protected agarrar(e: PointerEvent): void {
    e.preventDefault();
    this.agarrado.set(true);
    this.impulso = 0;
    this.el.setPointerCapture(e.pointerId);
  }

  /** Sigue girando un poco con el envión del dedo. */
  protected soltar(): void {
    this.agarrado.set(false);
    this.y.update((v) => v + Math.max(-90, Math.min(90, this.impulso * 5)));
  }

  protected girar(e: PointerEvent): void {
    if (!this.agarrado()) return;
    this.impulso = e.movementX;
    this.y.update((v) => v + e.movementX * 0.6);
    this.x.update((v) => Math.max(-35, Math.min(35, v - e.movementY * 0.3)));
  }
}
