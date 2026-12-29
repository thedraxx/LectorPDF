import {
  Component,
  ElementRef,
  afterNextRender,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Medida, TAPA, recorte } from './encuadre';

/** Las fotos de celular son enormes: alcanza con esto para recortar con calidad. */
const LADO_MAXIMO = 3000;

@Component({
  selector: 'app-editor-tapa',
  template: `
    <dialog
      #dialogo
      aria-labelledby="titulo-editor"
      (cancel)="$event.preventDefault(); cancelado.emit()"
    >
      <h2 id="titulo-editor">{{ titulo() }}</h2>
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
      <div class="zona" [hidden]="error()">
        <canvas
          #lienzo
          tabindex="0"
          role="img"
          aria-label="Recorte. Arrastrá o usá las flechas para moverlo."
          [width]="medida().ancho"
          [height]="medida().alto"
          [style.aspect-ratio]="medida().ancho + ' / ' + medida().alto"
          (pointerdown)="agarrar($event)"
          (pointermove)="mover($event)"
          (pointerup)="agarrado = false"
          (pointercancel)="agarrado = false"
          (keydown)="teclear($event)"
        ></canvas>
        <p class="suave">Arrastrá la imagen para acomodarla.</p>
        <label
          >Tamaño
          <input
            #z
            type="range"
            min="1"
            max="8"
            step="0.01"
            [value]="zoom()"
            (input)="zoom.set(z.valueAsNumber)"
          />
        </label>
      </div>
      <div class="acciones">
        <button
          type="button"
          class="principal"
          [disabled]="!imagen() || guardando()"
          (click)="guardar()"
        >
          Guardar
        </button>
        <button type="button" [disabled]="!imagen()" (click)="girar()">Girar</button>
        <button type="button" (click)="cancelado.emit()">Cancelar</button>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(26rem, calc(100vw - 1.5rem));
      max-height: calc(100dvh - 1.5rem);
      padding: 1.2rem;
      overflow: auto;
      border: 0;
      border-radius: 22px;
      background: var(--panel);
      transition:
        opacity 0.35s,
        transform 0.5s var(--fluido);
      color: var(--tinta);
    }
    @starting-style {
      dialog[open] {
        opacity: 0;
        transform: translateY(40px) scale(0.94);
      }
    }
    dialog::backdrop {
      backdrop-filter: blur(8px);
      animation: aparece 0.35s;
      background: rgb(0 0 0 / 0.7);
    }
    @keyframes aparece {
      from {
        opacity: 0;
      }
    }
    .zona {
      display: grid;
      gap: 0.6rem;
      justify-items: center;
      margin: 0.8rem 0;
    }
    .zona[hidden] {
      display: none;
    }
    canvas {
      width: auto;
      height: min(24rem, 52dvh);
      background: var(--pared);
      cursor: grab;
      touch-action: none;
    }
    label {
      display: grid;
      width: 100%;
    }
    input {
      min-height: 0;
      padding: 0;
      border: 0;
      accent-color: var(--cinta);
    }
    .acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.8rem;
    }
  `,
})
export class EditorTapa {
  readonly archivo = input.required<Blob>();
  readonly titulo = input.required<string>();
  readonly medida = input<Medida>(TAPA);
  readonly listo = output<Blob>();
  readonly cancelado = output<void>();

  protected readonly imagen = signal<HTMLCanvasElement | null>(null);
  protected readonly zoom = signal(1);
  protected readonly error = signal('');
  protected readonly guardando = signal(false);
  protected agarrado = false;
  private readonly centro = signal({ x: 0.5, y: 0.5 });
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');

  constructor() {
    afterNextRender(() => {
      this.dialogo().nativeElement.showModal();
      void this.abrir();
    });
    effect(() => this.dibujar());
  }

  private async abrir(): Promise<void> {
    try {
      const foto = await createImageBitmap(this.archivo());
      const escala = Math.min(1, LADO_MAXIMO / Math.max(foto.width, foto.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(foto.width * escala));
      c.height = Math.max(1, Math.round(foto.height * escala));
      c.getContext('2d')!.drawImage(foto, 0, 0, c.width, c.height);
      foto.close();
      this.imagen.set(c);
    } catch {
      this.error.set('No se pudo abrir la imagen. Probá con un archivo JPG, PNG o WebP.');
    }
  }

  private dibujar(): void {
    const img = this.imagen();
    if (!img) return;
    const r = recorte(
      img.width,
      img.height,
      { zoom: this.zoom(), ...this.centro() },
      this.medida(),
    );
    const { ancho, alto } = this.medida();
    const ctx = this.lienzo().nativeElement.getContext('2d')!;
    // fondo blanco para las imágenes con transparencia, porque se guardan en JPG
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, ancho, alto);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, ancho, alto);
  }

  /** Mueve la imagen una fracción del alto y ancho visibles. */
  private desplazar(dx: number, dy: number): void {
    const img = this.imagen();
    if (!img) return;
    const r = recorte(
      img.width,
      img.height,
      { zoom: this.zoom(), ...this.centro() },
      this.medida(),
    );
    const n = recorte(
      img.width,
      img.height,
      {
        zoom: this.zoom(),
        x: (r.x + r.w / 2 - dx * r.w) / img.width,
        y: (r.y + r.h / 2 - dy * r.h) / img.height,
      },
      this.medida(),
    );
    this.centro.set({ x: (n.x + n.w / 2) / img.width, y: (n.y + n.h / 2) / img.height });
  }

  protected agarrar(e: PointerEvent): void {
    this.agarrado = true;
    this.lienzo().nativeElement.setPointerCapture(e.pointerId);
  }

  protected mover(e: PointerEvent): void {
    if (!this.agarrado) return;
    const c = this.lienzo().nativeElement;
    this.desplazar(e.movementX / c.clientWidth, e.movementY / c.clientHeight);
  }

  protected teclear(e: KeyboardEvent): void {
    const paso = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    if (!paso) return;
    e.preventDefault();
    this.desplazar(paso[0] * 0.02, paso[1] * 0.02);
  }

  protected girar(): void {
    const img = this.imagen();
    if (!img) return;
    const c = document.createElement('canvas');
    c.width = img.height;
    c.height = img.width;
    const ctx = c.getContext('2d')!;
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, 0, 0);
    this.centro.set({ x: 0.5, y: 0.5 });
    this.zoom.set(1);
    this.imagen.set(c);
  }

  protected guardar(): void {
    this.guardando.set(true);
    this.dibujar();
    this.lienzo().nativeElement.toBlob(
      (b) => {
        this.guardando.set(false);
        if (b) this.listo.emit(b);
        else this.error.set('No se pudo guardar la imagen. Probá con otra.');
      },
      'image/jpeg',
      0.88,
    );
  }
}
