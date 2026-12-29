import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Biblioteca } from '../datos/biblioteca';
import { Libro } from '../datos/libro';
import { Preferencias } from '../datos/preferencias';
import { TapaLibro } from './tapa-libro';

@Component({
  selector: 'app-pagina-biblioteca',
  imports: [RouterLink, TapaLibro],
  templateUrl: './pagina-biblioteca.html',
  styleUrl: './pagina-biblioteca.css',
  host: {
    '(dragover)': 'arrastrar($event)',
    '(dragleave)': 'salir($event)',
    '(drop)': 'soltar($event)',
    '[class.soltando]': 'soltando()',
  },
})
export class PaginaBiblioteca {
  private readonly biblioteca = inject(Biblioteca);
  protected readonly preferencias = inject(Preferencias);
  protected readonly libros = this.biblioteca.libros;
  protected readonly actual = computed(() => this.libros().find((l) => l.abierto && l.avance < 1));
  protected readonly cargando = signal(true);
  protected readonly agregando = signal(false);
  protected readonly soltando = signal(false);
  protected readonly avisos = signal<string[]>([]);
  protected readonly aQuitar = signal<Libro | null>(null);

  constructor() {
    this.biblioteca
      .cargar()
      .catch(() =>
        this.avisos.set(['El navegador no permite guardar libros. Probá fuera del modo privado.']),
      )
      .finally(() => this.cargando.set(false));
  }

  protected elegir(entrada: HTMLInputElement): void {
    const archivos = Array.from(entrada.files ?? []);
    entrada.value = '';
    void this.agregar(archivos);
  }

  protected arrastrar(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    this.soltando.set(true);
  }

  protected salir(e: DragEvent): void {
    const hacia = e.relatedTarget as Node | null;
    if (!hacia || !(e.currentTarget as Node).contains(hacia)) this.soltando.set(false);
  }

  protected soltar(e: DragEvent): void {
    e.preventDefault();
    this.soltando.set(false);
    void this.agregar(Array.from(e.dataTransfer?.files ?? []));
  }

  protected porcentaje(l: Libro): string {
    if (!l.abierto) return 'Sin empezar';
    return l.avance >= 1 ? 'Terminado' : `${Math.floor(l.avance * 100)}% leído`;
  }

  protected async quitar(l: Libro): Promise<void> {
    this.aQuitar.set(null);
    await this.biblioteca.quitar(l.id);
  }

  private async agregar(archivos: File[]): Promise<void> {
    if (!archivos.length || this.agregando()) return;
    this.agregando.set(true);
    this.avisos.set([]);
    try {
      this.avisos.set((await this.biblioteca.agregar(archivos)).avisos);
    } finally {
      this.agregando.set(false);
    }
  }
}
