# LectorPDF

Lector de libros open source para leer, organizar y convertir tus PDF y EPUB.

El proyecto recién empieza. Hoy funciona el lector web, que también convierte PDF a EPUB.

## Estado

- [x] Conversor de PDF con texto a EPUB (`conversor/`, Python)
- [x] Lector de PDF y EPUB con biblioteca local (`app/`, Angular)
- [x] Convertir a EPUB desde el lector
- [x] Metas, estadísticas y libros en papel
- [ ] Código de barras e importación de Goodreads
- [ ] OCR para libros escaneados
- [ ] Android y iOS

## Probar el lector

Abrí https://thedraxx.github.io/LectorPDF/. Tus libros quedan en tu navegador: no se suben a ningún lado. Solo la página de un autor usa internet: busca su nombre en Wikipedia, Wikidata y Open Library.

Para correrlo en tu computadora, las instrucciones están en [app/README.md](app/README.md).

## Probar el conversor

Las instrucciones están en [conversor/README.md](conversor/README.md). Todo corre en tu computadora: ningún libro se sube a internet.

## Colaborar

Abrí un issue antes de un cambio grande, así lo charlamos. Para cambios en el conversor, corré `python prueba_control.py` y comprobá que siga pasando.

Si un PDF se convierte mal, contá qué falló y pegá su entrada de `informe.json`. No adjuntes libros con derechos de autor.

## Licencia

[MPL 2.0](LICENSE)
