# Lector

App web en Angular para leer PDF y EPUB. Los libros se guardan en el navegador (IndexedDB): no hay servidor ni cuenta.

## Usarla

Necesita Node.js 22.22.3 o superior dentro de la 22, o 24.15 o superior.

```
npm install
npm start
```

Abrí http://localhost:4200 y agregá un libro.

Si borrás los datos del sitio en el navegador, se borra también tu biblioteca. Conservá los archivos originales.

## Desarrollo

```
npx ng test --watch=false
npx ng build
```

Cada cambio en `main` se publica solo en GitHub Pages (`.github/workflows/publicar.yml`), si las pruebas pasan.

- `src/app/datos/`: biblioteca, guardado local, preferencias y lectura de archivos
- `src/app/biblioteca/`: pantalla con los estantes
- `src/app/libro/`, `anio/` y `autor/`: ficha con el libro en 3D, resumen del año y libros por autor
- `src/app/libro/editor-tapa.ts`: recorte de portada y contraportada (800 × 1200) y de lomo (200 × 1200)
- `src/app/datos/autores.ts`: biografía (Wikipedia), datos (Wikidata) y libros (Open Library) de cada autor. Se guardan 30 días
- `src/app/datos/tapas-abiertas.ts`: portada y sinopsis de cada libro, desde Open Library y Wikipedia
- `src/app/datos/copia.ts`: copia de seguridad en un ZIP, con `biblioteca.json` y los libros con su nombre
- `src/app/datos/goodreads.ts`: importación del CSV de Goodreads
- `src/app/datos/codigo-de-barras.ts` e `isbn.ts`: lector de códigos (zxing-wasm) y búsqueda por ISBN
- `src/app/datos/ritmo.ts` y `sagas.ts`: tiempo que falta, avance de la meta y orden de las sagas
- `src/app/estanteria/`: ordenar los libros, elegir el material del mueble y poner adornos
- `src/app/sala/`: la biblioteca en 3D, con three.js. `mueble.ts` reparte los libros en tablas, `libros-3d.ts` y `adornos-3d.ts` arman los modelos y `escena.ts` maneja la cámara, la luz y los toques
- `public/adornos/`: las imágenes salen de los modelos 3D. Si cambiás uno, empaquetá `herramientas/fotos-adornos.ts` con esbuild, abrilo en el navegador y guardá lo que deja en `fotos`
- `src/app/datos/subrayados.ts` y `src/app/lector/marcar.ts`: subrayados y notas, con su lugar en cada formato
- `src/app/comun/`: tapa, lomo, barra de navegación, íconos y animaciones (`movimiento.ts`)
- `src/app/conversor/`: convierte PDF a EPUB dentro del navegador. `leer-pagina.ts` saca letras e imágenes, `renglones.ts` y `bloques.ts` rearman el texto y `epub.ts` escribe el archivo
- `src/app/conversor/reconocer.ts`: lee el texto de los PDF escaneados con tesseract.js. El motor y los idiomas (español e inglés) se publican con la app, en `tesseract/`
- `src/app/conversor/indice.ts`: arma los capítulos con la página del índice, cuando el PDF no trae marcadores
- `src/app/lector/aislar.ts`: los libros no ejecutan código. Safari obliga a dar permiso de scripts al marco del EPUB para recibir los toques, así que cada capítulo se limpia y lleva una política que los prohíbe
- `src/app/datos/caras.ts`: guarda las imágenes como datos sueltos donde el navegador no acepta `Blob`, como Safari en modo privado
- `src/app/conversor/formulas.ts`: guarda como imagen las fórmulas y los gráficos dibujados con líneas
- `src/app/conversor/correcciones.ts`: arregla los errores que más se repiten al leer un escaneo
- `src/app/conversor/tinta.ts`: busca fotos, números de notas y guías de puntos en la imagen de una hoja escaneada
- `src/app/libro/conversiones.ts`: conversiones en marcha; siguen aunque se salga de la ficha
- `src/app/lector/`: pantalla de lectura. `vista-pdf.ts` usa PDF.js y `vista-epub.ts` usa epub.js; las dos cumplen la interfaz `Vista`

`package.json` fuerza una versión nueva de `@xmldom/xmldom` porque la que pide epub.js tiene fallas de seguridad conocidas.
