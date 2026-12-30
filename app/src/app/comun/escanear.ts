import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { bajarTapa, comparable, mismoAutor, urlDeTapa } from '../datos/autores';
import { Biblioteca } from '../datos/biblioteca';
import { leerCodigos, prepararLector } from '../datos/codigo-de-barras';
import { LibroPorIsbn, buscarPorIsbn, leerIsbn } from '../datos/isbn';
import { Estado } from '../datos/libro';
import { leerPaginas } from '../datos/papel';

/** Alcanza para que el código se lea apenas entra en cuadro, sin gastar batería de más. */
const CADA_MS = 180;
/** Ancho al que se achica cada cuadro: más detalle no mejora la lectura y la hace lenta. */
const ANCHO = 960;

@Component({
  selector: 'app-escanear',
  imports: [RouterLink],
  template: `
    <dialog #dialogo aria-labelledby="titulo-escanear" (cancel)="$event.preventDefault(); cerrar()">
      <h2 id="titulo-escanear">{{ paso() === 'ficha' ? 'Revisá los datos' : 'Escanear libro' }}</h2>

      <!-- el video no se quita al mostrar la ficha: volver a pedir la cámara tarda -->
      <div class="visor" [hidden]="paso() !== 'camara' || !!falla()">
        <video #video autoplay muted playsinline></video>
        <span class="marco" aria-hidden="true"></span>
      </div>

      @if (paso() === 'camara') {
        <p role="status">{{ falla() || mensaje() }}</p>
        <div class="acciones">
          <button type="button" (click)="foto.click()">Usar una foto</button>
          <button type="button" (click)="cerrar()">
            {{ agregados() ? 'Terminar' : 'Cancelar' }}
          </button>
        </div>
        <input
          #foto
          type="file"
          hidden
          accept="image/*"
          aria-label="Foto del código de barras"
          (change)="leerFoto(foto)"
        />
        <form class="mano" (submit)="$event.preventDefault(); escribir(n.value)">
          <label
            >O escribí el ISBN
            <input #n inputmode="numeric" autocomplete="off" placeholder="978…" maxlength="20"
          /></label>
          <button type="submit">Buscar</button>
        </form>
        <p class="suave chico">El código se consulta en Open Library. La imagen no se envía.</p>
      } @else if (paso() === 'buscando') {
        <p role="status">Buscando {{ isbn() }}…</p>
        <div class="acciones"><button type="button" (click)="volver()">Cancelar</button></div>
      } @else {
        @if (!libro()) {
          <p role="status">{{ mensaje() }}</p>
        }
        @if (repetido(); as r) {
          <p role="status">
            Ya tenés este libro.
            <a [routerLink]="['/libro', r.id]" (click)="cerrado.emit()">Ver la ficha</a>
          </p>
        }
        <form (submit)="$event.preventDefault(); guardar(t.value, a.value, p.value)">
          <div class="datos">
            @if (libro()?.tapa; as tapa) {
              <img [src]="url(tapa)" alt="" (error)="$any($event.target).hidden = true" />
            }
            <div class="campos">
              <label
                >Título
                <input
                  #t
                  required
                  maxlength="300"
                  autocomplete="off"
                  [value]="libro()?.titulo ?? ''"
              /></label>
              <label
                >Autor <input #a maxlength="200" autocomplete="off" [value]="libro()?.autor ?? ''"
              /></label>
              <label
                >Páginas
                <input
                  #p
                  type="number"
                  inputmode="numeric"
                  min="1"
                  max="99999"
                  step="1"
                  placeholder="Opcional"
                  [value]="libro()?.paginas ?? ''"
              /></label>
            </div>
          </div>
          <div class="estados" role="group" aria-label="Estado">
            @for (e of estados; track e.valor) {
              <button
                type="button"
                [attr.aria-pressed]="estado() === e.valor"
                (click)="estado.set(e.valor)"
              >
                {{ e.nombre }}
              </button>
            }
          </div>
          @if (error()) {
            <p role="alert">{{ error() }}</p>
          }
          <div class="acciones">
            <button type="submit" class="principal" [disabled]="guardando()">
              {{ repetido() ? 'Agregar igual' : 'Agregar' }}
            </button>
            <button type="button" [disabled]="guardando()" (click)="volver()">Escanear otro</button>
          </div>
        </form>
      }
    </dialog>
  `,
  styles: `
    dialog {
      width: min(28rem, calc(100vw - 1.5rem));
      max-height: calc(100dvh - 1.5rem);
      padding: 1.3rem;
      overflow: auto;
      border: 0;
      border-radius: 22px;
      background: var(--panel);
      color: var(--tinta);
      transition:
        opacity 0.35s,
        transform 0.5s var(--fluido);
    }
    @starting-style {
      dialog[open] {
        opacity: 0;
        transform: translateY(40px) scale(0.94);
      }
    }
    dialog::backdrop {
      background: rgb(0 0 0 / 0.6);
      backdrop-filter: blur(8px);
    }
    .visor {
      position: relative;
      margin-top: 1rem;
      overflow: hidden;
      border-radius: 14px;
      background: #000;
    }
    video {
      display: block;
      width: 100%;
      aspect-ratio: 4 / 3;
      object-fit: cover;
    }
    .marco {
      position: absolute;
      inset: 28% 12%;
      border: 3px solid #fff;
      border-radius: 10px;
      box-shadow: 0 0 0 100vmax rgb(0 0 0 / 0.35);
    }
    p {
      margin: 0.9rem 0;
    }
    form {
      display: grid;
      gap: 0.9rem;
      margin-top: 1rem;
    }
    label {
      display: grid;
      gap: 0.25rem;
    }
    input {
      width: 100%;
      min-width: 0;
    }
    .mano {
      grid-template-columns: 1fr auto;
      align-items: end;
    }
    .chico {
      margin-bottom: 0;
      font-size: 0.9rem;
    }
    .datos {
      display: flex;
      gap: 1rem;
      align-items: start;
    }
    .datos img {
      width: 96px;
      border-radius: 3px;
    }
    .campos {
      display: grid;
      flex: 1;
      gap: 0.7rem;
      min-width: 0;
    }
    .estados {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      padding: 3px;
      border-radius: 999px;
      background: var(--boton);
    }
    .estados button {
      min-height: 2.2rem;
      padding-inline: 0.3rem;
      background: none;
    }
    .estados button[aria-pressed='true'] {
      background: var(--fondo);
      font-weight: 700;
    }
    .acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
  `,
})
export class Escanear {
  readonly cerrado = output<void>();
  private readonly biblioteca = inject(Biblioteca);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  protected readonly estados: { valor: Estado; nombre: string }[] = [
    { valor: 'pendiente', nombre: 'Por leer' },
    { valor: 'leyendo', nombre: 'Leyendo' },
    { valor: 'leido', nombre: 'Leído' },
  ];
  protected readonly paso = signal<'camara' | 'buscando' | 'ficha'>('camara');
  protected readonly mensaje = signal('Abriendo la cámara…');
  /** Por qué no hay cámara. Queda la foto y el ISBN escrito. */
  protected readonly falla = signal('');
  protected readonly isbn = signal('');
  protected readonly libro = signal<LibroPorIsbn | null>(null);
  protected readonly estado = signal<Estado>('pendiente');
  protected readonly error = signal('');
  protected readonly guardando = signal(false);
  protected readonly agregados = signal(0);
  protected readonly repetido = computed(() => {
    const [isbn, l] = [this.isbn(), this.libro()];
    return this.biblioteca
      .libros()
      .find(
        (x) =>
          x.isbn === isbn ||
          (l && comparable(x.titulo) === comparable(l.titulo) && mismoAutor(x.autor, l.autor)),
      );
  });

  private camara?: MediaStream;
  private reloj?: ReturnType<typeof setTimeout>;
  private cerrada = false;
  private readonly lienzo = document.createElement('canvas');
  /** Una lectura suelta puede salir mal: vale cuando se repite. */
  private visto = '';
  /** El último libro sigue frente a la cámara: no se vuelve a abrir. */
  private anterior = '';

  constructor() {
    void this.biblioteca.cargar().catch(() => undefined);
    afterNextRender(() => {
      this.dialogo().nativeElement.showModal();
      void this.abrirCamara();
    });
    inject(DestroyRef).onDestroy(() => {
      this.cerrada = true;
      clearTimeout(this.reloj);
      this.camara?.getTracks().forEach((t) => t.stop());
    });
  }

  protected readonly url = (t: number) => urlDeTapa(t, 'M');

  protected cerrar(): void {
    if (!this.guardando()) this.cerrado.emit();
  }

  private async abrirCamara(): Promise<void> {
    const otra = 'Podés usar una foto o escribir el ISBN.';
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.falla.set(`Este navegador no deja usar la cámara acá. ${otra}`);
        return;
      }
      const camara = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      if (this.cerrada) return camara.getTracks().forEach((t) => t.stop());
      this.camara = camara;
      const video = this.video().nativeElement;
      video.srcObject = camara;
      await video.play();
      await prepararLector();
      this.apuntar();
      this.mirar();
    } catch (e) {
      const nombre = (e as Error)?.name;
      this.falla.set(
        nombre === 'NotAllowedError'
          ? `No hay permiso para usar la cámara. Se cambia en la configuración del navegador. ${otra}`
          : nombre === 'NotFoundError'
            ? `No hay una cámara conectada. ${otra}`
            : `No se pudo abrir la cámara. ${otra}`,
      );
    }
  }

  private apuntar(): void {
    this.mensaje.set('Apuntá al código de barras de la contratapa.');
  }

  private mirar(): void {
    if (this.cerrada) return;
    this.reloj = setTimeout(async () => {
      if (this.paso() === 'camara') await this.leerCuadro().catch(() => undefined);
      this.mirar();
    }, CADA_MS);
  }

  private async leerCuadro(): Promise<void> {
    const video = this.video().nativeElement;
    if (!video.videoWidth || document.hidden) return;
    const escala = Math.min(1, ANCHO / video.videoWidth);
    this.lienzo.width = Math.round(video.videoWidth * escala);
    this.lienzo.height = Math.round(video.videoHeight * escala);
    const dibujo = this.lienzo.getContext('2d', { willReadFrequently: true })!;
    dibujo.drawImage(video, 0, 0, this.lienzo.width, this.lienzo.height);
    const codigos = await leerCodigos(
      dibujo.getImageData(0, 0, this.lienzo.width, this.lienzo.height),
    );
    if (!codigos.length || this.paso() !== 'camara') return;
    const isbn = codigos.map(leerIsbn).find(Boolean);
    if (!isbn) {
      this.mensaje.set('Ese código no es de un libro. El correcto empieza con 978 o 979.');
      return;
    }
    if (isbn === this.anterior) return;
    if (isbn !== this.visto) {
      this.visto = isbn;
      return;
    }
    navigator.vibrate?.(60);
    await this.buscar(isbn);
  }

  protected async leerFoto(entrada: HTMLInputElement): Promise<void> {
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;
    const avisar = (t: string) => (this.falla() ? this.falla.set(t) : this.mensaje.set(t));
    avisar('Leyendo la foto…');
    try {
      const isbn = (await leerCodigos(archivo)).map(leerIsbn).find(Boolean);
      if (isbn) await this.buscar(isbn);
      else avisar('No se ve un código de libro en esa foto. Probá más cerca y con buena luz.');
    } catch {
      avisar('No se pudo leer esa foto.');
    }
  }

  protected async escribir(texto: string): Promise<void> {
    const isbn = leerIsbn(texto);
    if (isbn) return this.buscar(isbn);
    const aviso = 'Ese ISBN no es válido. Tiene 10 o 13 cifras.';
    if (this.falla()) this.falla.set(aviso);
    else this.mensaje.set(aviso);
  }

  private async buscar(isbn: string): Promise<void> {
    this.isbn.set(isbn);
    this.libro.set(null);
    this.error.set('');
    this.paso.set('buscando');
    let aviso = '';
    let libro: LibroPorIsbn | null = null;
    try {
      libro = await buscarPorIsbn(isbn);
      if (!libro) aviso = 'Open Library no tiene este libro. Completá los datos y se guarda igual.';
    } catch {
      aviso = 'No se pudo consultar Open Library. Podés completar los datos a mano.';
    }
    // pudo cancelar mientras buscaba
    if (this.paso() !== 'buscando' || this.isbn() !== isbn) return;
    this.libro.set(libro);
    this.mensaje.set(aviso);
    this.paso.set('ficha');
  }

  protected volver(): void {
    this.anterior = this.isbn();
    this.visto = '';
    this.isbn.set('');
    this.libro.set(null);
    this.apuntar();
    this.paso.set('camara');
  }

  protected async guardar(titulo: string, autor: string, paginas: string): Promise<void> {
    if (!titulo.trim()) return this.error.set('Escribí el título del libro.');
    this.guardando.set(true);
    this.error.set('');
    try {
      const { titulo: guardado } = await this.biblioteca.agregarPapel({
        titulo,
        autor,
        paginas: leerPaginas(paginas),
        estado: this.estado(),
        isbn: this.isbn(),
        saga: this.libro()?.saga,
        tapa: await bajarTapa(this.libro()?.tapa),
      });
      this.agregados.update((n) => n + 1);
      this.volver();
      const aviso = `Listo: “${guardado}” está en tu biblioteca. Podés seguir con otro.`;
      if (this.falla()) this.falla.set(aviso);
      else this.mensaje.set(aviso);
    } catch {
      this.error.set('No se pudo guardar. Probá fuera del modo privado del navegador.');
    } finally {
      this.guardando.set(false);
    }
  }
}
