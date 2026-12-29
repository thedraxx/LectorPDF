# Conversor de PDF a EPUB

Versión de línea de comandos, útil para convertir una carpeta entera y comparar resultados. El lector usa su propia versión en TypeScript, en `app/src/app/conversor/`, con el mismo método.

Necesita Python 3.10 o más nuevo. Todo corre en tu PC: ningún archivo sale de ahí.

1. Cloná el repo y abrí una terminal en `conversor/`.
2. Creá la carpeta `pdfs` y copiá tus PDF.
3. Ejecutá:

```
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python convertir.py pdfs
```

Los EPUB y `informe.html` quedan en la carpeta `salida`.

Para probar rápido con las primeras 30 páginas: `python convertir.py pdfs --paginas 30`

## Qué PDF conviene elegir

- 3 novelas de editoriales distintas
- 2 ensayos con notas al pie
- 1 libro con imágenes
- 1 a dos columnas
- 1 técnico con tablas
- 2 escaneados

## Límites

- Escaneados: se detectan, no se convierten (falta OCR).
- Con contraseña: se informan y no se abren.
- Fórmulas matemáticas: salen mal.
- Notas: se enlazan si la marca es superíndice y hay una sola nota con ese número;
  las notas que reinician la numeración quedan sin enlace.
- Dibujos vectoriales: no se extraen.

`prueba_control.py` crea PDF con texto conocido y mide cuánto se conserva
(necesita `pip install reportlab`).
