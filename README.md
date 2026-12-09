# Zein da Zein? Zubietan

Juego web del concurso «Zein da Zein?» de Zubieta: 73 caricaturas, 73 participantes y seis pistas por ficha.

- **Web publicada**: <https://irjrubiolhusurbil.github.io/zein-da-zein/>
- **Repositorio**: <https://github.com/irjrubiolhusurbil/zein-da-zein>
- **Supabase**: proyecto `zein-da-zein` (región `eu-west-1`).
- **QR para carteles**: `qr-zein-da-zein.png`.

- **Web**: HTML/CSS/JS estático (sin build de Node), generado con Python.
- **Datos**: extraídos de los PDF originales con PyMuPDF.
- **Envíos**: Supabase (Postgres + RPC segura).
- **Publicación**: GitHub Pages desde `docs/`.

## Estructura

```
data/
  game.json          datos extraídos (nombres, fichas, pistas)
  cards/             caricaturas (públicas)
  participants/      fotos reales (NO se publican)
docs/
  index.html         interfaz
  assets/style.css   estilos
  assets/app.js      lógica del juego
  assets/data.js     datos generados por build.py
  assets/cards/      caricaturas copiadas
  assets/config.js   URL y anon key de Supabase
supabase/schema.sql  tabla + función de envío
build.py             genera docs/ a partir de data/game.json
```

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

Los envíos se guardan en `public.submissions`. La tabla tiene RLS activado y no es accesible con la clave anon: solo se escribe a través de la función `submit_game`, que valida el plazo (17/12/2026 23:59, hora peninsular) y los datos.

Para corregir a mano:

```sql
select id, player_name, email, answered_count, updated_at, answers
from public.submissions
order by updated_at desc;
```

## GitHub Pages

La web se publica desde la carpeta `docs/` de la rama `main` (sin Actions).

1. Crea el repositorio y sube el proyecto.
2. En **Settings → Pages**, elige **Deploy from a branch**.
3. Selecciona la rama `main` y la carpeta `/docs`.
4. Guarda y espera un par de minutos.

## Privacidad

La web solo publica las caricaturas. Las fotos reales de `data/participants/` se usan únicamente como referencia interna y están excluidas del repositorio mediante `.gitignore`. Los nombres y emails se recogen para gestionar el concurso.

## Notas sobre las pistas

- Las escuelas se muestran con su pueblo entre paréntesis cuando se ha podido localizar.
- Las tallas `<40` llevan la indicación `(neska)`, tal como pidió la organización.
- `Gay Mur Ikastetxea` no se ha podido localizar con certeza; aparece sin pueblo. Si la organización lo confirma, se añade en `SCHOOL_TOWNS` de `build.py`.
- `Betharram` se ha asignado a Azpeitia (Sagrado Corazón Betharram Ikastetxea).
- `Labiaga Ikastola` se ha asignado a Bera (Nafarroa), no a Usurbil.
