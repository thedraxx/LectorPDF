import { Injectable } from '@angular/core';
import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { Libro } from './libro';

interface Esquema extends DBSchema {
  libros: { key: string; value: Libro };
  archivos: { key: string; value: ArrayBuffer };
}

/** Guarda fichas y archivos en IndexedDB. Van separados para listar sin cargar los libros. */
@Injectable({ providedIn: 'root' })
export class BaseLocal {
  private readonly db: Promise<IDBPDatabase<Esquema>> = openDB<Esquema>('lector-pdf', 1, {
    upgrade(db) {
      db.createObjectStore('libros');
      db.createObjectStore('archivos');
    },
  });

  async listar(): Promise<Libro[]> {
    return (await this.db).getAll('libros');
  }

  async guardar(libro: Libro, archivo: ArrayBuffer): Promise<void> {
    const tx = (await this.db).transaction(['libros', 'archivos'], 'readwrite');
    await Promise.all([
      tx.objectStore('libros').put(libro, libro.id),
      tx.objectStore('archivos').put(archivo, libro.id),
      tx.done,
    ]);
  }

  /** Lee y escribe en la misma transacción para no pisar cambios de otra pestaña. */
  async actualizar(id: string, cambios: Partial<Libro>): Promise<Libro | undefined> {
    const tx = (await this.db).transaction('libros', 'readwrite');
    const actual = await tx.store.get(id);
    const nuevo = actual && { ...actual, ...cambios };
    if (nuevo) await tx.store.put(nuevo, id);
    await tx.done;
    return nuevo;
  }

  async archivo(id: string): Promise<ArrayBuffer | undefined> {
    return (await this.db).get('archivos', id);
  }

  async borrar(id: string): Promise<void> {
    const tx = (await this.db).transaction(['libros', 'archivos'], 'readwrite');
    await Promise.all([
      tx.objectStore('libros').delete(id),
      tx.objectStore('archivos').delete(id),
      tx.done,
    ]);
  }
}
