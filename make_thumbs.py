import io
import os
import shutil
import subprocess
import sys

from PIL import Image, ImageOps, ImageStat

ORIGEN = 'gallery'
DESTINO = 'thumbs'
EXTENSIONES_IMG = ('.png', '.jpg', '.jpeg', '.webp')
EXTENSIONES_VID = ('.mp4', '.webm', '.mov')
LADO_CORTO = 480
CALIDAD = 80


def redimensionar_y_guardar(im, destino):
    im = ImageOps.exif_transpose(im)
    ancho, alto = im.size
    escala = min(1.0, LADO_CORTO / min(ancho, alto))
    if escala < 1.0:
        im = im.resize(
            (max(1, round(ancho * escala)), max(1, round(alto * escala))),
            Image.LANCZOS,
        )
    im = im.convert('RGBA' if 'A' in im.getbands() or im.mode == 'P' else 'RGB')
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    im.save(destino, 'WEBP', quality=CALIDAD, method=6)


TIEMPOS_FRAME = ('00:00:00.5', '00:00:01', '00:00:02', '00:00:00')
BRILLO_MINIMO = 18   # 0-255; por debajo se considera un fotograma casi negro


def _frame_en(origen, tiempo):
    cmd = ['ffmpeg', '-y', '-loglevel', 'error']
    if tiempo != '00:00:00':
        cmd += ['-ss', tiempo]
    cmd += ['-i', origen, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-']
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0 or not res.stdout:
        return None, res.stderr.decode('utf-8', errors='ignore').strip()
    im = Image.open(io.BytesIO(res.stdout))
    im.load()
    return im, ''


def extraer_frame_video(origen):
    """Primer fotograma que no sea (casi) negro; si todos lo son, usa el más claro."""
    mejor, mejor_brillo, ultimo_error = None, -1, ''
    for tiempo in TIEMPOS_FRAME:
        im, error = _frame_en(origen, tiempo)
        if im is None:
            ultimo_error = error or ultimo_error
            continue
        brillo = ImageStat.Stat(im.convert('L')).mean[0]
        if brillo >= BRILLO_MINIMO:
            return im
        if brillo > mejor_brillo:
            mejor, mejor_brillo = im, brillo
    if mejor is None:
        raise RuntimeError(ultimo_error or 'FFmpeg no devolvió fotograma')
    return mejor


def generar():
    creadas = omitidas = errores = 0
    tiene_ffmpeg = shutil.which('ffmpeg') is not None

    for raiz, _dirs, archivos in os.walk(ORIGEN):
        for nombre in archivos:
            nombre_lower = nombre.lower()
            es_img = nombre_lower.endswith(EXTENSIONES_IMG)
            es_vid = nombre_lower.endswith(EXTENSIONES_VID)
            if not (es_img or es_vid):
                continue

            origen = os.path.join(raiz, nombre)
            relativa = os.path.relpath(origen, ORIGEN)
            destino = os.path.join(DESTINO, relativa + '.webp')

            if os.path.exists(destino) and os.path.getmtime(destino) >= os.path.getmtime(origen):
                omitidas += 1
                continue

            if es_vid and not tiene_ffmpeg:
                errores += 1
                print(f'ERR {origen}: FFmpeg no está instalado', file=sys.stderr)
                continue

            try:
                if es_img:
                    with Image.open(origen) as im:
                        redimensionar_y_guardar(im, destino)
                else:
                    with extraer_frame_video(origen) as im:
                        redimensionar_y_guardar(im, destino)
                creadas += 1
                print(f'OK  {destino}')
            except Exception as e:
                errores += 1
                print(f'ERR {origen}: {e}', file=sys.stderr)

    print(f'\nMiniaturas creadas/actualizadas: {creadas} · sin cambios: {omitidas} · errores: {errores}')


if __name__ == '__main__':
    if not os.path.isdir(ORIGEN):
        print(f"No existe la carpeta '{ORIGEN}'.")
        sys.exit(0)
    generar()
    