# Zein da Zein? Zubietan

Juego web del concurso «Zein da Zein?» de Zubieta: 73 caricaturas, 73 participantes, seis pistas por ficha, tablero filtrable y comparador de pistas.

- **Web publicada**: <https://irjrubiolhusurbil.github.io/zein-da-zein/>
- **Repositorio**: <https://github.com/irjrubiolhusurbil/zein-da-zein>
- **Supabase**: proyecto `zein-da-zein` (región `eu-west-1`).
- **QR para carteles**: `qr-zein-da-zein.png`.

- **Web**: HTML/CSS/JS estático (sin build de Node), generado con Python.
- **Idioma**: interfaz en euskera.
- **Datos**: extraídos de los PDF originales con PyMuPDF.
- **Envíos**: Supabase (Postgres + RPC segura).
- **Progreso**: se guarda por email en Supabase y se recupera al entrar desde otro dispositivo.
- **Publicación**: GitHub Pages desde `docs/`.

## Estructura

```
data/
  game.json          datos extraídos (nombres, fichas, pistas)
  cards/             caricaturas (públicas)
  participants/      fotos originales (las copias públicas van en docs/assets/participants/)
docs/
  index.html         interfaz
  assets/style.css   estilos
  assets/app.js      lógica del juego
  assets/data.js     datos generados por build.py
  assets/cards/      caricaturas copiadas
  assets/participants/ fotos reales copiadas
  assets/config.js   URL y anon key de Supabase
supabase/schema.sql  tabla + función de envío
build.py             genera docs/ a partir de data/game.json
```

## Qué incluye

- **Juego ficha a ficha** con guardado automático en Supabase. No se guarda progreso en `localStorage`: la nube es la única copia. La primera vez se lee y se borra la copia antigua.
- **Tablero** con vista de cuadrícula, tabla tipo Excel, modo **Emparejar** y **Gráficos**. Filtros combinables por escuela, pueblo, mayoría de edad, talla, `neska`, ojos, afición, edificio y estado. En «Emparejar» se ven las fichas filtradas y las caras a la vez, con la puntuación de coincidencia de cada cara respecto a la ficha seleccionada. Dos casillas permiten ocultar las fichas y las caras que ya están emparejadas. Los gráficos muestran, para cada pista, cuántas fichas, cuántas caras y cuántas fichas asignadas hay por valor, con una casilla «Sin asignar» para incluir los valores que aún no tienen dato.
- **Caras**: galería de los 73 participantes con foto real, nombre y número. Se pueden asignar directamente a la ficha actual.
- **Comparar pistas**: cada nombre puede tener sus 8 pistas (las 6 originales + pueblo y `neska`). La tabla compara esas pistas con cualquier ficha y marca coincidencias en verde y fallos en rojo.
- **Sincronización por email**: al poner el mismo correo en otro dispositivo se cargan respuestas, pistas manuales y la ficha actual. La copia de la nube manda; el botón «Hodeitik kargatu» vuelve a traerla.
- **Copia de seguridad** en JSON con respuestas, pistas manuales y datos del jugador.

No se guarda progreso en `localStorage`. Solo se recuerdan nombre, email y consentimiento en `sessionStorage` durante la pestaña, para no pedirlos en cada recarga. Si se cierra la pestaña, hay que volver a introducir el email; las respuestas siguen en Supabase.

## Uso local

```powershell
py -3.10 build.py
# sirve docs/ con cualquier servidor estático, por ejemplo:
py -3.10 -m http.server 8080 --directory docs
```

Abre `http://localhost:8080`.

## Supabase

1. Crea un proyecto en <https://supabase.com/dashboard>.
2. Abre **SQL Editor** y ejecuta `supabase/schema.sql`.
3. Copia **Project URL** y **anon public key** en `docs/assets/config.js`.
4. Vuelve a ejecutar `build.py` (o edita el archivo directamente) y publica.

Los envíos se guardan en `public.submissions`. El progreso se guarda en `public.progress`, con una fila por email. Ambas tablas tienen RLS activado y no son accesibles con la clave anon: solo se escriben a través de `submit_game`, `save_progress` y `load_progress`. La función de envío valida el plazo (17/12/2026 23:59, hora peninsular) y los datos.

Para corregir a mano:

```sql
select id, player_name, email, answered_count, updated_at, answers
from public.submissions
order by updated_at desc;

-- Progreso guardado por email
select email, player_name, current_card, updated_at
from public.progress
order by updated_at desc;
```

## GitHub Pages

La web se publica desde la carpeta `docs/` de la rama `main` (sin Actions).

1. Crea el repositorio y sube el proyecto.
2. En **Settings → Pages**, elige **Deploy from a branch**.
3. Selecciona la rama `main` y la carpeta `/docs`.
4. Guarda y espera un par de minutos.

## Privacidad

La web publica las caricaturas del juego y las fotos reales que la organización ha facilitado para el concurso. Las copias públicas están en `docs/assets/participants/`; las originales de `data/participants/` siguen excluidas del repositorio mediante `.gitignore`. La página lleva `noindex` y `robots.txt` para no aparecer en buscadores. Los nombres y emails de los jugadores se recogen solo para gestionar el concurso. En el navegador solo se guarda la identidad de la sesión en `sessionStorage`; las respuestas se guardan en Supabase.

## Notas sobre las pistas

- Las escuelas se muestran con su pueblo entre paréntesis cuando se ha podido localizar.
- Las tallas `<40` llevan la indicación `(neska)`, tal como pidió la organización.
- `Gay Mur Ikastetxea` se ha asignado a Hernani.
- `Betharram` se ha asignado a Azpeitia (Sagrado Corazón Betharram Ikastetxea).
- `Labiaga Ikastola` se ha asignado a Bera (Nafarroa), no a Usurbil.
