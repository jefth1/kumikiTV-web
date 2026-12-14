# kumikiTV Web

Reproductor web para cuentas Xtream Codes y listas M3U, pensado para la tele, la PC y el celular. Escribe tu usuario, tu contraseña y la dirección HTTPS de tu servicio, con el puerto si lo lleva. Si el sitio tiene configurado un solo proveedor, la dirección no se pide.

## Uso

- Inicio junta lo que dejaste a medias, tus últimos canales, Mi lista y lo recién llegado. TV en vivo, Películas y Series se filtran por categoría, y la búsqueda ignora acentos y mayúsculas. Al bajar se cargan más títulos.
- TV en vivo muestra el número de canal y, si el proveedor trae guía, qué están pasando. Al teclear un número mientras ves un canal se salta a él.
- Durante el video, G o el botón Canales abre la lista sin cortar la reproducción. En series, al terminar un episodio empieza el siguiente.
- Con "Recordarme en este equipo" se guardan la dirección del servidor, la sesión (hasta 30 días), Mi lista y el avance de películas y episodios. La contraseña nunca se guarda. En Ajustes se ve la vigencia de la cuenta, y ahí se cierra la sesión o se borra todo de ese equipo.
- El botón Atrás del navegador o del teléfono cierra el video o regresa una vista.
- Ajustes activa letras grandes para la tele e inicio sin sonido. El botón de ayuda muestra los atajos. Las flechas y Enter sirven para navegar. Al reproducir, usa CH +/−, Re Pág y Av Pág o números para elegir un canal de TV en vivo y Esc para volver. La tecla L agrega un título a Mi lista o lo quita.
- La opción secundaria de enlace o archivo admite videos compatibles, listas M3U con entradas HTTPS y HLS por URL. Los enlaces libres se abren directamente desde el navegador. No hay retransmisión para esa opción.
- En navegadores con bloqueo de reproducción automática, pulsa reproducir en el video.

## Conexión y privacidad

El cliente intenta iniciar sesión con el proveedor directamente. Cuando es necesario, el sitio privado autentica la cuenta y pide los catálogos y las señales al proveedor desde un Worker. El servidor usa HTTPS y guarda los datos de la conexión en un token cifrado que dura 12 horas, o 30 días si se marca "Recordarme". El token solo se abre junto con una cookie HttpOnly de ese navegador, así que copiarlo no sirve en otro equipo. No hay base de datos de contraseñas. Las solicitudes de medios pueden contener el token cifrado. Las imágenes de catálogo las solicita el navegador. El proveedor, los servidores de medios y la infraestructura pueden registrar solicitudes. Utiliza solo fuentes de confianza.

El servidor privado admite dominios HTTPS públicos y requiere una clave secreta KUMIKI_SESSION_KEY de 32 bytes en base64.

### Abrir el sitio sin cuenta de ChatGPT

1. En Sites, define la variable `KUMIKI_PROVIDERS` con los dominios de tus proveedores, separados por comas y con puerto si lo llevan. Ejemplo: `tv.ejemplo.com, otro.ejemplo.net:8443`. Con un solo proveedor, la página entra nada más con usuario y contraseña, sin mostrar la dirección.
2. Publica esta versión.
3. En Share, cambia el acceso del sitio a público.

El servidor solo se conecta a los dominios de esa lista. Sin la lista, quien no tenga cuenta de ChatGPT verá la página, pero el servidor no conectará su cuenta de IPTV. No uses la lista para dar paso a proveedores que no conoces: el servidor retransmite su video. Tras 10 intentos fallidos en 10 minutos desde la misma red se pide esperar; es un freno por instancia, no un límite global.

Para generar el Worker con sus recursos ejecuta node build.mjs. La copia portátil dist/index.html funciona sin instalar paquetes, con acceso directo y las limitaciones de CORS. Usa la página publicada para aprovechar la conexión privada.

## Cómo se reproduce

- TV en vivo: hls.js y mpegts.js.
- Películas y episodios MP4: el propio navegador.
- MKV y otros archivos que el navegador no abre solo: `dist/pelicula.js`, un reproductor que corre completo en el navegador. Lee el archivo por partes con una sola conexión, lo reempaqueta sin recomprimir el video y convierte el audio AC3 o E-AC3 si hace falta. Permite adelantar, atrasar, retomar y elegir idioma; si hay audio en español, empieza con ese. Necesita que el proveedor permita pedir partes del archivo.

## Límites

La versión alojada no recomprime video: una película HEVC (H.265) solo abre si el dispositivo la sabe leer, y el audio DTS no se convierte. En TV en vivo, un canal HEVC o con audio AC3 también depende del dispositivo. Los formatos de TV disponibles dependen de la cuenta. El proveedor puede limitar el número de conexiones, los orígenes y las IP permitidas. Si falla un canal, comprueba que la cuenta no esté en uso en otro reproductor. Los catálogos de más de 16 MiB se intentan descargar por categoría cuando hay categorías disponibles.

El sello y las tipografías se tomaron del proyecto de escritorio. Geist y Geist Mono incluyen su licencia OFL. Se usan bajo demanda hls.js 1.7.5, mpegts.js 1.8.2, y Mediabunny 1.66.7 con su extensión AC3 (MPL 2.0, con decodificador de FFmpeg bajo LGPL 2.1; código fuente en https://github.com/Vanilagy/mediabunny), sin modificar y con sus licencias en dist/assets.

## Vista local en tiempo real

Con Node.js 22 o posterior, ejecuta `node preview.mjs` desde la raíz del proyecto y abre http://127.0.0.1:8775/. No hace falta instalar dependencias. Los cambios en `dist/estilo.css` se aplican sin recargar la sesión. Al guardar HTML, JavaScript o recursos de la interfaz se recarga la página y la sesión guardada se recupera. Si reinicias la vista local hay que volver a entrar, porque su clave es temporal. Para detener la vista, usa Ctrl+C en la terminal que la inició.

La vista local ejecuta el conector IPTV en tu computadora y usa FFmpeg como respaldo: convierte a MP4 fragmentado con H.264 y AAC las películas, episodios y canales que el navegador no puede leer, como HEVC en un equipo sin soporte. La terminal muestra un registro de cada video con su tipo y resultado, sin direcciones ni datos de la cuenta. Para esta función necesitas FFmpeg en el PATH, con soporte para libx264. La conversión se realiza mientras ves el video, con ancho máximo de 1280 píxeles, con la primera pista de audio. Se puede adelantar y atrasar: cada salto pide al proveedor solo la parte necesaria. El video H.264 se pasa sin recomprimir. No se sube el video a GitHub ni se escribe un archivo de video en disco.

## Redirecciones de medios

La cuenta requiere HTTPS. Si el proveedor redirige a un servidor de video por HTTP, se intenta primero HTTPS, en el mismo puerto y en el 443. Si ninguno responde, el reproductor pregunta una vez si quieres ver el video sin cifrar. Muchos proveedores incluyen el usuario y la contraseña en ese enlace, así que alguien en el camino entre el servidor y el proveedor podría leerlos. El permiso se recuerda por cuenta si marcaste "Recordarme" y se quita en Ajustes. Siempre se rechazan destinos de red reservados.

Algunos servicios de alojamiento no pueden abrir servidores de video con dirección numérica (IP). En ese caso el reproductor lo avisa; la vista local no tiene ese límite.
