# kumikiTV Web

Abre dist/index.html en un navegador reciente o sirve el contenido de dist desde un sitio HTTPS. Para desarrollo local en esta carpeta, ejecuta `python3 -m http.server 8775 --bind 127.0.0.1 --directory dist` y visita http://127.0.0.1:8775/. No hay instalación ni compilación. La vista desde archivo puede tener restricciones de portapapeles o de origen.

## Fuentes
- Pega una URL HTTPS de audio o video compatible con el navegador, una lista M3U o un manifiesto HLS. Un enlace a una página de video no es un enlace directo.
- Abre archivos locales de video, audio o listas con enlaces HTTPS absolutos. Los manifiestos HLS requieren su URL de origen. Límite de lista de 16 MiB y 40 000 entradas.
- Para Xtream Codes usa la base HTTPS del servidor de confianza, usuario y contraseña. Incluye TV en vivo por HLS y películas según el contenedor y los códecs del equipo. No incluye un catálogo propio, guía de programación ni sección de series.
- Para listados y reproducción por hls.js el proveedor necesita permitir CORS, incluidos segmentos y claves de HLS. No se retransmiten señales ni se convierten códecs. No se admiten páginas con DRM o servicios que requieran encabezados personalizados.

## Controles
Pulsa Controles para ver las teclas. Las flechas mueven el foco y Enter selecciona. En los selectores, izquierda y derecha cambian de opción. Al reproducir, usa CH +/−, Re Pág y Av Pág o números para elegir el canal de la lista filtrada. Usa Esc para volver. En TV activa los controles grandes desde Ajustes. El navegador del televisor puede reservar algunas teclas.

## Privacidad
La aplicación no guarda historial, credenciales ni listas en almacenamiento persistente. Los favoritos duran una sesión. Vaciar sesión recarga el reproductor. El proveedor y los servidores de medios ven las peticiones y pueden registrarlas, incluidas las credenciales en URL que requiere Xtream. Usa solo fuentes de confianza. El navegador puede gestionar su propia caché y autocompletado.

## Recursos
El sello y las tipografías se tomaron del proyecto de escritorio kumikiTV. La ilustración es original para esta página. Geist y Geist Mono incluyen su licencia OFL. Se incluye hls.js 1.7.5 con su licencia en dist/assets. El reproductor se carga bajo demanda.
