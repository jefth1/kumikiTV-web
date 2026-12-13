# kumikiTV Web

En la página privada, escribe la URL HTTPS de tu proveedor Xtream Codes, usuario y contraseña. Incluye el puerto si el proveedor lo indica. No pegues una contraseña dentro de la URL. Se verifica la cuenta antes de solicitar las secciones de TV en vivo, películas y series.

## Uso

- Todo reúne las tres secciones. Busca por título y filtra por categoría. Se muestran 48 títulos por página. En Series, entra en una serie y elige la temporada y el episodio.
- El corazón guarda el título durante la sesión. Salir cierra la sesión de IPTV y limpia la vista. El acceso privado al sitio es independiente.
- Ajustes activa controles grandes, inicio sin sonido o HLS nativo. Controles muestra los atajos. Las flechas y Enter sirven para navegar. Al reproducir, usa CH +/−, Re Pág y Av Pág o números para elegir un canal y Esc para volver.
- La opción secundaria de enlace o archivo admite videos compatibles, listas M3U con entradas HTTPS y HLS por URL. Los enlaces libres se abren directamente desde el navegador. No hay retransmisión para esa opción.
- En navegadores con bloqueo de reproducción automática, pulsa reproducir en el video.

## Conexión y privacidad

El cliente intenta iniciar sesión con el proveedor directamente. Cuando es necesario, el sitio privado autentica la cuenta y pide los catálogos y las señales al proveedor desde un Worker. El servidor usa HTTPS, requiere la identidad de Sites y vincula los datos de la conexión a un token cifrado de hasta 12 horas. No hay base de datos de contraseñas. Las solicitudes de medios pueden contener el token cifrado. Las imágenes de catálogo las solicita el navegador. El proveedor, los servidores de medios y la infraestructura pueden registrar solicitudes. Utiliza solo fuentes de confianza.

El servidor privado admite dominios HTTPS públicos y requiere una clave secreta KUMIKI_SESSION_KEY de 32 bytes en base64. No publiques el servidor como un servicio anónimo. Para generar el Worker con sus recursos ejecuta node build.mjs. La copia portátil dist/index.html funciona sin instalar paquetes, con acceso directo y las limitaciones de CORS. Usa la página publicada para aprovechar la conexión privada.

## Límites

La versión alojada no convierte códecs. Una pista AC3, un video HEVC o ciertos archivos MKV pueden fallar según el dispositivo. Los formatos de TV disponibles dependen de la cuenta. El proveedor puede limitar el número de conexiones, los orígenes y las IP permitidas. Si falla un canal, comprueba que la cuenta no esté en uso en otro reproductor. Los catálogos de más de 16 MiB se intentan descargar por categoría cuando hay categorías disponibles.

El sello y las tipografías se tomaron del proyecto de escritorio. Geist y Geist Mono incluyen su licencia OFL. Se usan hls.js 1.7.5 y mpegts.js 1.8.2 bajo demanda, con sus licencias en dist/assets.

## Vista local en tiempo real

Con Node.js 22 o posterior, ejecuta `node preview.mjs` desde la raíz del proyecto y abre http://127.0.0.1:8775/. No hace falta instalar dependencias. Los cambios en `dist/estilo.css` se aplican sin recargar la sesión. Al guardar HTML, JavaScript o recursos de la interfaz se recarga la página y se reinicia la sesión. Para detener la vista, usa Ctrl+C en la terminal que la inició.

La vista local ejecuta el conector IPTV en tu computadora y usa FFmpeg para convertir películas y episodios MKV a MP4 fragmentado con H.264 y AAC. Para esta función necesitas FFmpeg en el PATH, con soporte para libx264. La conversión se realiza mientras ves el video, con ancho máximo de 1280 píxeles, con la primera pista de audio. La duración indicada y la búsqueda pueden ser limitadas. No se sube el video a GitHub ni se escribe un archivo de video en disco.

## Redirecciones de medios

La cuenta requiere HTTPS. Si el proveedor redirige a un servidor de video por HTTP, se intenta primero HTTPS. Si falla, puedes autorizar HTTP para la sesión desde el aviso del reproductor. Esto puede exponer el enlace temporal y la señal a la red. No lo uses en redes que no sean de confianza. Se rechazan destinos de red reservados y enlaces HTTP que incluyan el usuario o la contraseña en texto reconocible. Para revocar la autorización, cierra la sesión.
