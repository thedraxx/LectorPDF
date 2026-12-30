import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Biblioteca } from '../datos/biblioteca';
import { Preferencias } from '../datos/preferencias';
import { Icono } from './icono';
import { Escanear } from './escanear';
import { ImportarGoodreads } from './importar-goodreads';
import { NuevoPapel } from './nuevo-papel';

/** Navegación: arriba en pantallas grandes, abajo en el celular. */
@Component({
  selector: 'app-barra',
  imports: [RouterLink, RouterLinkActive, Icono, Escanear, ImportarGoodreads, NuevoPapel],
  host: { '(document:keydown.escape)': 'menu.set(false)' },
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
      <div class="agregar">
        <button
          type="button"
          class="principal"
          [disabled]="biblioteca.agregando()"
          [attr.aria-expanded]="menu()"
          (click)="menu.set(!menu())"
        >
          {{ biblioteca.agregando() ? 'Agregando…' : 'Agregar libros' }}
        </button>
        @if (menu()) {
          <div class="fuera" (click)="menu.set(false)"></div>
          <div class="menu" animate.enter="brota" animate.leave="se-cierra">
            <button type="button" (click)="menu.set(false); selector.click()">PDF o EPUB</button>
            <button type="button" (click)="menu.set(false); escanear.set(true)">
              Escanear código de barras
            </button>
            <button type="button" (click)="menu.set(false); papel.set(true)">
              Libro en papel, a mano
            </button>
            <button type="button" (click)="menu.set(false); goodreads.set(true)">
              Importar de Goodreads
            </button>
          </div>
        }
      </div>
      <input
        #selector
        type="file"
        hidden
        multiple
        accept=".pdf,.epub,application/pdf,application/epub+zip"
        (change)="elegir(selector)"
      />
    </nav>
    @if (papel()) {
      <app-nuevo-papel (cerrado)="papel.set(false)" />
    }
    @if (escanear()) {
      <app-escanear (cerrado)="escanear.set(false)" />
    }
    @if (goodreads()) {
      <app-importar-goodreads (cerrado)="goodreads.set(false)" />
    }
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
    .agregar {
      position: relative;
    }
    .fuera {
      position: fixed;
      z-index: 5;
      inset: 0;
    }
    .menu {
      position: absolute;
      z-index: 6;
      top: calc(100% + 0.5rem);
      right: 0;
      display: grid;
      width: max-content;
      min-width: 100%;
      padding: 0.4rem;
      border-radius: 18px;
      background: var(--panel);
      box-shadow:
        0 12px 50px #0005,
        0 0 0 1px color-mix(in srgb, var(--tinta) 10%, transparent);
      transform-origin: 85% 0;
    }
    .menu button {
      border-radius: 13px;
      background: none;
      text-align: left;
    }
    .brota {
      animation: brota 0.4s var(--fluido);
    }
    .se-cierra {
      animation: brota 0.2s var(--fluido) reverse forwards;
    }
    @keyframes brota {
      from {
        opacity: 0;
        transform: scale(0.5);
      }
    }
    @media (max-width: 640px) {
      .menu {
        top: auto;
        bottom: calc(100% + 0.7rem);
        transform-origin: 85% 100%;
      }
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
  protected readonly menu = signal(false);
  protected readonly papel = signal(false);
  protected readonly goodreads = signal(false);
  protected readonly escanear = signal(false);

  protected elegir(entrada: HTMLInputElement): void {
    const archivos = Array.from(entrada.files ?? []);
    entrada.value = '';
    void this.biblioteca.recibir(archivos);
  }
}
