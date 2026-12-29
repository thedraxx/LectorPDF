import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { Icono } from '../comun/icono';
import { Movimiento } from '../comun/movimiento';
import { Biblioteca } from '../datos/biblioteca';
import { Diario } from '../datos/diario';
import { Libro, Lugar } from '../datos/libro';
import { LETRA, Preferencias } from '../datos/preferencias';
import { Vista } from './vista';
import { VistaEpub } from './vista-epub';
import { VistaPdf } from './vista-pdf';

@Component({
  selector: 'app-pagina-lector',
  imports: [RouterLink, VistaPdf, VistaEpub, Icono],
  templateUrl: './pagina-lector.html',
  styleUrl: './pagina-lector.css',
  host: { '(document:keydown)': 'teclear($event)' },
})
export class PaginaLector {
  readonly id = input.required<string>();
  private readonly biblioteca = inject(Biblioteca);
  private readonly titulo = inject(Title);
  private readonly router = inject(Router);
  private readonly diario = inject(Diario);
  private ultimoPaso = 0;
  protected readonly preferencias = inject(Preferencias);
  protected readonly letra = LETRA;
  protected readonly abierto = signal<{ libro: Libro; datos: ArrayBuffer } | null>(null);
  protected readonly error = signal('');
  protected readonly lugar = signal<Lugar | null>(null);
  protected readonly zoom = signal(1);
  protected readonly panel = signal<'indice' | 'ajustes' | null>(null);
  private readonly pdf = viewChild(VistaPdf);
  private readonly epub = viewChild(VistaEpub);
  protected readonly vista = computed<Vista | undefined>(() => this.pdf() ?? this.epub());
  protected readonly porcentaje = computed(() => Math.floor((this.lugar()?.avance ?? 0) * 100));

  constructor() {
    const movimiento = inject(Movimiento);
    effect(() => movimiento.viaja.set(this.id()));
    effect(() => void this.abrir(this.id()));
  }

  private async abrir(id: string): Promise<void> {
    try {
      const abierto = await this.biblioteca.abrir(id);
      if (!abierto) return this.error.set('Este libro no está en tu biblioteca.');
      this.titulo.setTitle(`${abierto.libro.titulo}, LectorPDF`);
      this.abierto.set(abierto);
    } catch {
      this.error.set('No se pudo leer la biblioteca de este navegador.');
    }
  }

  protected mover(lugar: Lugar): void {
    this.lugar.set(lugar);
    const ahora = Date.now();
    if (this.ultimoPaso) this.diario.anotar((ahora - this.ultimoPaso) / 1000);
    this.ultimoPaso = ahora;
    void this.biblioteca.actualizar(this.id(), lugar);
  }

  /** Lo decide quien lee: abrir una nota al final del libro no es terminarlo. */
  protected async terminar(): Promise<void> {
    await this.biblioteca.actualizar(this.id(), { terminado: Date.now() });
    await this.router.navigate(['/libro', this.id()]);
  }

  protected fallar(): void {
    this.error.set('No se pudo abrir el libro. Puede que el archivo esté dañado.');
  }

  protected saltar(entrada: HTMLInputElement): void {
    this.vista()?.irAlAvance(entrada.valueAsNumber / 100);
  }

  protected alternar(panel: 'indice' | 'ajustes'): void {
    this.panel.update((p) => (p === panel ? null : panel));
  }

  protected irA(destino: string): void {
    this.panel.set(null);
    this.vista()?.irA(destino);
  }

  protected acercar(delta: number): void {
    this.zoom.update((z) => Math.min(3, Math.max(0.5, Math.round((z + delta) * 100) / 100)));
  }

  protected teclear(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') return this.panel.set(null);
    // la barra de avance ya usa las flechas
    if ((e.target as Element | null)?.tagName === 'INPUT' || this.panel()) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') this.vista()?.siguiente();
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') this.vista()?.anterior();
    else return;
    e.preventDefault();
  }
}
