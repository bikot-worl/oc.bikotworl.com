import json
import os
import re
from urllib.parse import quote

SITE_URL = 'https://oc.bikotworl.com'          # coincide con el archivo CNAME
DEFAULT_OG_IMAGE = f'{SITE_URL}/assets/OC.png'
VIDEO_RE = re.compile(r'\.(mp4|webm|mov)$', re.I)
SAMPLE_RE = re.compile(r'const sampleItem\s*=\s*\{[\s\S]*?\n\s*\};')


def a_lista(valor):
    """fileURL/description/timestamp/tags pueden venir como texto suelto o como lista."""
    if valor is None:
        return []
    return valor if isinstance(valor, list) else [valor]


def normalizar(item):
    item = dict(item)
    for clave in ('fileURL', 'description', 'timestamp', 'tags'):
        item[clave] = a_lista(item.get(clave))
    return item


def html_attr(texto):
    return (texto.replace('&', '&amp;').replace('"', '&quot;')
                 .replace('<', '&lt;').replace('>', '&gt;'))


def url_absoluta(ruta_relativa):
    """'../gallery/Meli/a b.png' -> 'https://oc.bikotworl.com/gallery/Meli/a%20b.png'"""
    limpia = re.sub(r'^(\.\./)+', '', ruta_relativa)
    return f"{SITE_URL}/{'/'.join(quote(p) for p in limpia.split('/'))}"


def generar_paginas_dibujos():
    html_template_path = 'data/system/plantilla.html'
    json_path = 'data/dibujos.json'
    output_dir = 'posts'

    for ruta in (html_template_path, json_path):
        if not os.path.exists(ruta):
            print(f"Error: No se encontró el archivo '{ruta}'.")
            return

    with open(html_template_path, 'r', encoding='utf-8') as f:
        plantilla = f.read()
    with open(json_path, 'r', encoding='utf-8') as f:
        dibujos = json.load(f)
    if isinstance(dibujos, dict):
        dibujos = [dibujos]

    # Misma regla que script.js (filtra items sin fileURL) para que la numeración coincida
    items = [normalizar(d) for d in dibujos if d and d.get('fileURL')]
    total = len(items)

    # 1) Se genera todo en memoria primero: si algo falla, no se borran los posts existentes
    paginas = {}
    for index, item in enumerate(items):
        numero = total - index

        # json.dumps escapa saltos de línea, comillas, etc. Además se neutraliza "</" para que
        # una descripción con "</script>" no cierre el bloque <script>.
        json_item = json.dumps(item, ensure_ascii=False, indent=12).replace('</', '<\\/')

        # Se usa una función como reemplazo: con un string, re.sub interpretaba "\n" como un
        # salto de línea real dentro de la cadena JS y rompía la página (ej. publicacion_92).
        html, n = SAMPLE_RE.subn(lambda _m: f'const sampleItem = {json_item};', plantilla, count=1)
        if n != 1:
            print(f"Error: no se encontró 'const sampleItem' en la plantilla (publicación {numero}).")
            return

        imagenes = [u for u in item['fileURL'] if not VIDEO_RE.search(u)]
        og_image = url_absoluta(imagenes[0]) if imagenes else DEFAULT_OG_IMAGE
        titulo = f'Publicación {numero} - Bikot'
        html = (html.replace('{{POST_TITLE}}', html_attr(titulo))
                    .replace('{{OG_IMAGE}}', html_attr(og_image))
                    .replace('{{OG_URL}}', f'{SITE_URL}/posts/publicacion_{numero}.html'))
        paginas[f'publicacion_{numero}.html'] = html

    # 2) Se reemplazan los posts anteriores
    os.makedirs(output_dir, exist_ok=True)
    for archivo in os.listdir(output_dir):
        if archivo.startswith('publicacion_') and archivo.endswith('.html') and archivo not in paginas:
            os.remove(os.path.join(output_dir, archivo))
    for nombre, html in paginas.items():
        with open(os.path.join(output_dir, nombre), 'w', encoding='utf-8', newline='\n') as f:
            f.write(html)
        print(f'Generado: {output_dir}/{nombre}')

    print(f"\n¡Proceso completado! Se generaron {len(paginas)} archivos en '{output_dir}/'.")


if __name__ == '__main__':
    generar_paginas_dibujos()
