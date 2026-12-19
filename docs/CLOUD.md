# Your own server (optional)

The app works without it. With a small server of your own, two things get better:

- **Sagas and "more like this"** come from TMDB (collections, completed with Wikidata, and TMDB's recommendations) instead of only Wikidata and Stremio's catalog by genre.
- **AI subtitle translations** are kept for all your TVs: a subtitle translated once is not translated again by any of them.

It is meant for one person or one household. It fits in Cloudflare's free plan (Workers + D1).

## What the app expects

Every request carries the header `x-etv-key` with the key you chose. Answer CORS for any origin (the app runs from the TV's local files).

| Route | Answer |
|---|---|
| `GET /related/{movie\|series}/{imdb id}` | `{ "saga": { "name": "...", "items": [Item] } \| null, "similar": [Item] }`, where an Item is `{ "imdb": "tt…", "type": "movie"\|"series", "name": "...", "year": "2021", "poster": "https://…", "current": true? }`. The saga is in release order. |
| `GET /subs?k={key}` | The saved translation as SRT text, or 404. |
| `PUT /subs?k={key}` | Body `{ "title": "...", "lang": "spa", "srt": "..." }`. Answer 204. |
| `GET /subs/list?title=...` | A JSON array (the app only uses it to check the address and key). |

## Set it up on the TV

Settings, Enhanced, Player, **Your own server**: enter the https address, then the key. The app checks it and says "Connected". **Remove** turns it off.

## Privacy and licenses

- The app sends the server only the key, the title's IMDb id and the translated subtitle with the title id. No account data, no stream links.
- Keep the key private, as you would the Gemini key. It is stored only on the TV.
- If your server uses TMDB, show TMDB's notice: "This product uses the TMDB API but is not endorsed or certified by TMDB", and follow TMDB's API terms (personal, non-commercial use). Wikidata's data is CC0.
- AI translations of subtitles are for your own viewing. Subtitles have authors: do not publish them. Subtitle sites that accept uploads mark machine translations as such, and many do not accept them.
