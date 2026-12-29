import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Preferencias } from './datos/preferencias';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {
  constructor() {
    // aplica el tema guardado desde el arranque
    inject(Preferencias);
  }
}
