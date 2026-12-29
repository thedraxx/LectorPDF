import { Component, computed, inject, signal } from '@angular/core';
import { Biblioteca } from '../datos/biblioteca';
import { Copia, ErrorCopia, Restaurado, nombreDeCopia } from '../datos/copia';
import { claveDia } from '../datos/diario';
import { Preferencias } from '../datos/preferencias';

const contar = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function contarRestaurado(r: Restaurado): string {
  const partes = [
    r.nuevos ? contar(r.nuevos, 'libro nuevo', 'libros nuevos') : '',
    r.actualizados ? contar(r.actualizados, 'actualizado', 'actualizados') : '',
    r.iguales ? contar(r.iguales, 'ya estaba al día', 'ya estaban al día') : '',
  ].filter(Boolean);
  const fallas = r.fallidos.length ? ` No se pudo traer: ${r.fallidos.join(', ')}.` : '';
  return `Copia restaurada: ${partes.join(', ') || 'no tenía libros'}.${fallas}`;
}

@Component({
  selector: 'app-copia-seguridad',
  template: `
    <h2>Copia de seguridad</h2>
    <p class="suave">
      Tus libros están solo en este navegador. La copia guarda en un archivo los libros, las
      portadas y tu avance. Sirve también para pasarlos a otro dispositivo.
    </p>
    <div class="acciones">
      @if (biblioteca.libros().length) {
        <button type="button" [disabled]="ocupado()" (click)="descargar()">Descargar copia</button>
      }
      <button type="button" [disabled]="ocupado()" (click)="archivo.click()">
        Restaurar una copia
      </button>
      <input
        #archivo
        type="file"
        hidden
        accept=".zip,application/zip"
        aria-label="Archivo de la copia"
        (change)="restaurar(archivo)"
      />
    </div>
    <p role="status">{{ estado() || ultima() }}</p>
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.6rem;
      justify-items: start;
      max-width: 62ch;
      margin-top: 3rem;
    }
    h2 {
      font-size: 1.3rem;
    }
    .acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    p:empty {
      display: none;
    }
  `,
})
export class CopiaSeguridad {
  protected readonly biblioteca = inject(Biblioteca);
  private readonly preferencias = inject(Preferencias);
  private readonly copia = inject(Copia);
  protected readonly ocupado = signal(false);
  protected readonly estado = signal('');
  protected readonly error = signal('');
  protected readonly ultima = computed(() => {
    if (!this.biblioteca.libros().length) return '';
    const cuando = this.preferencias.copia();
    if (!cuando) return 'Todavía no hiciste ninguna.';
    const dia = new Date(cuando);
    return claveDia(dia) === claveDia(new Date())
      ? 'Última copia: hoy.'
      : `Última copia: ${dia.toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })}.`;
  });

  protected async descargar(): Promise<void> {
    await this.hacer('No se pudo hacer la copia. Probá de nuevo.', async () => {
      const blob = await this.copia.crear((n, total) =>
        this.estado.set(`Copiando ${n + 1} de ${total}…`),
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombreDeCopia();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      this.preferencias.copia.set(Date.now());
      const megas = (blob.size / 1024 / 1024).toLocaleString('es-AR', { maximumFractionDigits: 1 });
      this.estado.set(`Copia lista (${megas} MB). Guardala fuera de este dispositivo.`);
    });
  }

  protected async restaurar(entrada: HTMLInputElement): Promise<void> {
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;
    await this.hacer('No se pudo restaurar la copia. Probá de nuevo.', async () => {
      const r = await this.copia.restaurar(archivo, (n, total) =>
        this.estado.set(`Restaurando ${n + 1} de ${total}…`),
      );
      this.estado.set(contarRestaurado(r));
    });
  }

  private async hacer(falla: string, tarea: () => Promise<void>): Promise<void> {
    this.ocupado.set(true);
    this.error.set('');
    this.estado.set('Preparando…');
    try {
      await tarea();
    } catch (e) {
      this.estado.set('');
      this.error.set(e instanceof ErrorCopia ? e.message : falla);
    } finally {
      this.ocupado.set(false);
    }
  }
}
