# LectorPDF

Lector de libros open source para leer, organizar y convertir tus PDF y EPUB.

El proyecto recién empieza. Hoy funciona el lector web, que también convierte PDF a EPUB.

## Estado

- [x] Conversor de PDF con texto a EPUB (`conversor/`, Python)
- [x] Lector de PDF y EPUB con biblioteca local (`app/`, Angular)
- [x] Convertir a EPUB desde el lector
- [x] Metas, estadísticas y libros en papel
- [x] Código de barras e importación de Goodreads
- [x] Subrayados y notas
- [x] OCR para libros escaneados, en español e inglés
- [x] Estantería con adornos y vista en 3D
- [ ] Cuenta opcional para sincronizar el avance entre dispositivos, sin subir los libros
- [ ] App para Android y iOS

La app va a reusar el código web y sumar lo que tiene sentido en un teléfono:

- Reconocer un libro por la tapa con la cámara
- Recordatorios para leer y aviso antes de cortar la racha
- Widget con el libro actual y su avance
- Abrir un PDF o EPUB desde otras apps
- Pasar de página con los botones de volumen, donde el sistema lo permita
- Guardar los libros como archivos de la app

## Probar el lector

Abrí https://thedraxx.github.io/LectorPDF/. Tus libros quedan en tu navegador: no se suben a ningún lado. Para mostrar portadas, sinopsis y datos de autores se consultan Open Library, Wikipedia y Wikidata con el título y el autor, nunca con el archivo. La búsqueda al agregar un libro se puede apagar.

Para correrlo en tu computadora, las instrucciones están en [app/README.md](app/README.md).

## Probar el conversor

Las instrucciones están en [conversor/README.md](conversor/README.md). Todo corre en tu computadora: ningún libro se sube a internet.

## Colaborar

Abrí un issue antes de un cambio grande, así lo charlamos. Para cambios en el conversor, corré `python prueba_control.py` y comprobá que siga pasando.

Si un PDF se convierte mal, contá qué falló y pegá su entrada de `informe.json`. No adjuntes libros con derechos de autor.

## Licencia

[MPL 2.0](LICENSE)
