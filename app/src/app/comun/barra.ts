import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Biblioteca } from '../datos/biblioteca';
import { Preferencias } from '../datos/preferencias';
import { Icono } from './icono';

/** Navegación: arriba en pantallas grandes, abajo en el celular. */
@Component({
  selector: 'app-barra',
  imports: [RouterLink, RouterLinkActive, Icono],
  template: `
    <nav aria-label="Principal">
      <a
        routerLink="/"
        routerLinkActive="activa"
        ariaCurrentWhenActive="page"
        [routerLinkActiveOptions]="{ exact: true }"
        >Biblioteca</a
      >
      <a routerLink="/anio" routerLinkActive="activa" ariaCurrentWhenActive="page">Tu año</a>
      <button
        type="button"
        class="tema"
        [attr.aria-label]="preferencias.tema() === 'claro' ? 'Usar modo oscuro' : 'Usar modo claro'"
        (click)="preferencias.alternarTema()"
      >
        <app-icono [nombre]="preferencias.tema() === 'claro' ? 'luna' : 'sol'" />
      </button>
      <button
        type="button"
        class="principal"
        [disabled]="biblioteca.agregando()"
        (click)="selector.click()"
      >
        {{ biblioteca.agregando() ? 'Agregando…' : 'Agregar libros' }}
      </button>
      <input
        #selector
        type="file"
        hidden
        multiple
        accept=".pdf,.epub,application/pdf,application/epub+zip"
        (change)="elegir(selector)"
      />
    </nav>
    <div role="status">
      @if (biblioteca.avisos().length) {
        <div class="avisos" animate.enter="entra" animate.leave="sale">
          <ul>
            @for (a of biblioteca.avisos(); track $index) {
              <li>{{ a }}</li>
            }
          </ul>
          <button type="button" (click)="biblioteca.avisos.set([])">Cerrar</button>
        </div>
      }
    </div>
  `,
  styles: `
    nav {
      view-transition-name: barra;
      display: flex;
      gap: 0.4rem 1.4rem;
      align-items: center;
      max-width: 1280px;
      margin: auto;
      padding: 0.9rem clamp(1rem, 4vw, 3rem);
    }
    a {
      padding: 0.4rem 0;
      font-weight: 700;
      text-decoration: none;
      color: var(--tinta-suave);
      background: linear-gradient(var(--cinta) 0 0) 0 100% / 0 3px no-repeat;
      transition:
        color 0.3s,
        background-size 0.45s var(--fluido);
    }
    a.activa {
      color: var(--tinta);
      background-size: 100% 3px;
    }
    .entra {
      animation: aviso 0.45s var(--fluido);
    }
    .sale {
      animation: aviso 0.25s var(--fluido) reverse forwards;
    }
    @keyframes aviso {
      from {
        opacity: 0;
        translate: 0 -14px;
        scale: 0.96;
      }
    }
    .tema {
      display: grid;
      place-items: center;
      width: 2.5rem;
      padding: 0;
      margin-left: auto;
    }
    .avisos {
      display: flex;
      gap: 1rem;
      align-items: start;
      justify-content: space-between;
      margin: 0 clamp(1rem, 4vw, 3rem);
      padding: 0.8rem 1rem;
      border-radius: 16px;
      background: var(--panel);
      box-shadow: 0 8px 30px #0003;
    }
    .avisos ul {
      margin: 0;
      padding: 0;
      list-style: none;
      overflow-wrap: anywhere;
    }
    @media (max-width: 640px) {
      nav {
        position: fixed;
        z-index: 5;
        inset: auto 0 0;
        justify-content: space-between;
        gap: 0.5rem;
        padding: 0.6rem 0.8rem calc(0.6rem + env(safe-area-inset-bottom));
        background: var(--fondo);
        border-top: 1px solid var(--estante);
      }
      a,
      button {
        font-size: 0.9rem;
        white-space: nowrap;
      }
      button {
        padding-inline: 0.6rem;
      }
      .tema {
        margin: 0;
      }
      .avisos {
        margin-top: 1rem;
      }
    }
  `,
})
export class Barra {
  protected readonly biblioteca = inject(Biblioteca);
  protected readonly preferencias = inject(Preferencias);

  protected elegir(entrada: HTMLInputElement): void {
    const archivos = Array.from(entrada.files ?? []);
    entrada.value = '';
    void this.biblioteca.recibir(archivos);
  }
}
