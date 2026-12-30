import { Component, computed, inject, input, signal } from '@angular/core';
import type { IdiomaOcr } from '../conversor/reconocer';
import { Biblioteca } from '../datos/biblioteca';
import { Libro } from '../datos/libro';
import { Conversiones } from './conversiones';

const VEREDICTOS = {
  bueno: 'El EPUB quedó bien.',
  revisar: 'El EPUB está listo, pero conviene revisarlo.',
  malo: 'El EPUB salió con muchos errores: quizá te convenga seguir con el PDF.',
};

@Component({
  selector: 'app-convertir-epub',
  template: `
    @if (progreso() !== null) {
      <label>
        {{ estado()?.leyendo ? 'Leyendo el texto' : 'Convirtiendo a EPUB' }}, {{ porcentaje() }}%
        <progress max="1" [value]="progreso()"></progress>
      </label>
      @if (estado()?.leyendo) {
        <p class="suave">{{ espera() }} Dejá esta pestaña abierta; podés seguir usando la app.</p>
        <div class="acciones">
          <button type="button" (click)="conversiones.cancelar(libro().id)">Cancelar</button>
        </div>
      }
    } @else if (estado()?.escaneado) {
      <div class="informe" animate.enter="entra">
        <p><strong>Este PDF son fotos de páginas</strong></p>
        <p class="suave">
          Para convertirlo hay que leer el texto de {{ estado()?.escaneado }} páginas. Lo hace tu
          navegador, sin subir el libro, y puede tardar varios minutos.
        </p>
        <label class="idioma">
          Idioma del libro
          <select [value]="idioma()" (change)="elegir($event)">
            <option value="spa">Español</option>
            <option value="eng">Inglés</option>
          </select>
        </label>
        <button type="button" (click)="convertir(idioma())">Leer el texto y convertir</button>
      </div>
    } @else {
      <div class="acciones">
        @if (libro().epub) {
          <button type="button" (click)="biblioteca.descargar(libro(), 'epub')">
            Descargar EPUB
          </button>
          <button type="button" (click)="convertir()">Volver a convertir</button>
        } @else {
          <button type="button" (click)="convertir()">Convertir a EPUB</button>
        }
      </div>
    }
    <div role="status">
      @if (estado()?.error; as error) {
        <p animate.enter="entra">{{ error }}</p>
      }
      @if (informe(); as i) {
        <div class="informe" animate.enter="entra">
          <p>
            <strong>{{ veredictos[i.veredicto] }}</strong>
          </p>
          <p class="suave">{{ resumen() }}</p>
          @if (i.avisos.length) {
            <ul>
              @for (a of i.avisos; track a) {
                <li>{{ a }}</li>
              }
            </ul>
          }
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.7rem;
      width: 100%;
      max-width: 32rem;
    }
    .acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
      align-items: center;
    }
    label {
      display: grid;
      gap: 0.4rem;
      font-variant-numeric: tabular-nums;
    }
    progress {
      width: 100%;
      height: 6px;
      overflow: hidden;
      appearance: none;
      border: 0;
      border-radius: 99px;
      background: var(--boton);
    }
    progress::-webkit-progress-bar {
      background: var(--boton);
    }
    progress::-webkit-progress-value {
      background: var(--cinta);
      transition: width 0.3s;
    }
    progress::-moz-progress-bar {
      background: var(--cinta);
    }
    .informe {
      padding: 1rem 1.2rem;
      border-radius: 16px;
      background: var(--pared);
    }
    .informe button {
      margin-top: 1rem;
    }
    .idioma {
      margin-top: 1rem;
    }
    ul {
      margin: 0.5rem 0 0;
      padding-left: 1.1rem;
    }
    .entra {
      animation: entra 0.45s var(--fluido);
    }
    @keyframes entra {
      from {
        opacity: 0;
        translate: 0 10px;
      }
    }
  `,
})
export class ConvertirEpub {
  readonly libro = input.required<Libro>();
  protected readonly biblioteca = inject(Biblioteca);
  protected readonly veredictos = VEREDICTOS;
  protected readonly conversiones = inject(Conversiones);
  protected readonly idioma = signal<IdiomaOcr>('spa');
  protected readonly estado = computed(() => this.conversiones.de(this.libro().id));
  protected readonly progreso = computed(() => this.estado()?.progreso ?? null);
  protected readonly informe = computed(() => this.estado()?.informe);
  protected readonly espera = computed(() => {
    const m = this.estado()?.faltan;
    if (m === undefined) return 'Calculando cuánto falta.';
    if (m < 1) return 'Falta menos de un minuto.';
    const n = Math.ceil(m);
    return `Faltan unos ${n} minutos.`;
  });
  protected readonly porcentaje = computed(() => Math.floor((this.progreso() ?? 0) * 100));
  protected readonly resumen = computed(() => {
    const i = this.informe();
    if (!i) return '';
    const n = (v: number, uno: string, varios: string) =>
      `${v.toLocaleString('es-AR')} ${v === 1 ? uno : varios}`;
    return [
      n(i.palabras, 'palabra', 'palabras'),
      n(i.capitulos, 'capítulo', 'capítulos'),
      ...(i.notas ? [n(i.notas, 'nota enlazada', 'notas enlazadas')] : []),
      ...(i.imagenes ? [n(i.imagenes, 'imagen', 'imágenes')] : []),
    ].join(', ');
  });

  protected elegir(e: Event): void {
    this.idioma.set((e.target as HTMLSelectElement).value as IdiomaOcr);
  }

  protected convertir(idioma?: IdiomaOcr): void {
    this.conversiones.convertir(this.libro(), idioma);
  }
}
