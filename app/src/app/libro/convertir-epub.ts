import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Informe } from '../conversor/tipos';
import { Biblioteca } from '../datos/biblioteca';
import { Libro } from '../datos/libro';

const VEREDICTOS = {
  bueno: 'El EPUB quedó bien.',
  revisar: 'El EPUB está listo, pero conviene revisarlo.',
  malo: 'El EPUB salió con muchos errores: quizá te convenga seguir con el PDF.',
};

@Component({
  selector: 'app-convertir-epub',
  imports: [RouterLink],
  template: `
    @if (progreso() !== null) {
      <label>
        Convirtiendo a EPUB, {{ porcentaje() }}%
        <progress max="1" [value]="progreso()"></progress>
      </label>
    } @else {
      <div class="acciones">
        @if (epub(); as e) {
          <a class="boton" [routerLink]="['/libro', e.id]">Ver el EPUB</a>
          <button type="button" (click)="biblioteca.descargar(e)">Descargar EPUB</button>
          <button type="button" (click)="convertir()">Volver a convertir</button>
        } @else {
          <button type="button" (click)="convertir()">Convertir a EPUB</button>
        }
      </div>
      @if (epub() && !informe()) {
        <p class="suave">Volver a convertir reemplaza el EPUB y borra su avance.</p>
      }
    }
    <div role="status">
      @if (error()) {
        <p animate.enter="entra">{{ error() }}</p>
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
  protected readonly progreso = signal<number | null>(null);
  protected readonly informe = signal<Informe | null>(null);
  protected readonly error = signal('');
  protected readonly porcentaje = computed(() => Math.floor((this.progreso() ?? 0) * 100));
  protected readonly epub = computed(() =>
    this.biblioteca.libros().find((l) => l.convertidoDe === this.libro().id),
  );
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

  protected async convertir(): Promise<void> {
    const pdf = this.libro();
    this.progreso.set(0);
    this.informe.set(null);
    this.error.set('');
    try {
      const { NecesitaOcr, convertirPdf } = await import('../conversor/convertir');
      try {
        const datos = await this.biblioteca.archivo(pdf.id);
        const { epub, informe } = await convertirPdf(datos, pdf, (p) => this.progreso.set(p));
        await this.biblioteca.agregarConversion(pdf, epub);
        this.informe.set(informe);
      } catch (e) {
        this.error.set(
          e instanceof NecesitaOcr
            ? 'Este PDF son fotos de páginas, sin texto. Todavía no se puede convertir.'
            : 'No se pudo convertir este PDF. Podés seguir leyéndolo como está.',
        );
      }
    } catch {
      this.error.set('No se pudo cargar el conversor. Revisá la conexión y probá de nuevo.');
    } finally {
      this.progreso.set(null);
    }
  }
}
