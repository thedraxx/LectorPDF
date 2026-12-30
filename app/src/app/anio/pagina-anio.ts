import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Barra } from '../comun/barra';
import { Movimiento } from '../comun/movimiento';
import { LomoLibro } from '../comun/lomo-libro';
import { Biblioteca } from '../datos/biblioteca';
import { Diario } from '../datos/diario';
import { decirMeta } from '../datos/ritmo';
import { Preferencias } from '../datos/preferencias';
import { resumir, ultimosDias } from './resumen';

@Component({
  selector: 'app-pagina-anio',
  imports: [RouterLink, Barra, LomoLibro],
  templateUrl: './pagina-anio.html',
  styleUrl: './pagina-anio.css',
})
export class PaginaAnio {
  private readonly biblioteca = inject(Biblioteca);
  private readonly diario = inject(Diario);
  protected readonly movimiento = inject(Movimiento);
  protected readonly preferencias = inject(Preferencias);
  protected readonly esteAnio = new Date().getFullYear();
  protected readonly anio = signal(this.esteAnio);
  protected readonly resumen = computed(() =>
    resumir(this.biblioteca.libros(), this.diario.dias(), this.anio()),
  );
  protected readonly dias = computed(() => ultimosDias(this.diario.dias(), new Date()));
  protected readonly maximo = computed(() => Math.max(1, ...this.dias().map((d) => d.minutos)));
  /** Con menos de media hora el gráfico no se estira: un minuto tiene que verse como un minuto. */
  protected readonly escala = computed(() => Math.max(30, this.maximo()));
  protected readonly hayTiempo = computed(() => this.dias().some((d) => d.minutos));
  protected readonly promedio = computed(() =>
    this.resumen().promedio?.toLocaleString('es-AR', { maximumFractionDigits: 1 }),
  );
  protected readonly tiempo = computed(() => {
    const m = this.resumen().minutos;
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  });
  protected readonly faltan = computed(
    () => this.preferencias.meta() - this.resumen().leidos.length,
  );

  protected readonly comoVoy = computed(() =>
    decirMeta(this.resumen().leidos.length, this.preferencias.meta()),
  );
  protected readonly porDia = computed(() => {
    const { minutos, dias } = this.resumen();
    return dias ? Math.round(minutos / dias) : 0;
  });

  constructor() {
    void this.biblioteca.cargar().catch(() => undefined);
    void this.diario.cargar().catch(() => undefined);
  }

  protected inicial(d: Date): string {
    return d.toLocaleDateString('es-AR', { weekday: 'narrow' });
  }
  protected fecha(d: Date): string {
    return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });
  }
}
