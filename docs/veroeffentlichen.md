# Veröffentlichen

Das Spiel steht unter https://karlshuld.meyden.org. Coolify baut es dort aus `main` mit dem `Dockerfile`; der `Caddyfile` beschreibt den Webserver.

- **Neue Version:** in Coolify bei der Anwendung `karlshuld` deployen. Das Packen der Texturen dauert einige Minuten, wenn sich Bilder geändert haben.
- **Neue Kacheln:** Sie stehen nicht in `main`, sondern als `world.tar.gz` allein im Branch `welt-daten`. Dort die neue Datei ablegen und im `Dockerfile` `WORLD_COMMIT` und `WORLD_SHA256` anpassen. Der Bau bricht ab, wenn die Prüfsumme nicht passt.
- **Fehler melden** (Taste B) geht nur mit dem Entwicklungsserver und ist online ausgeblendet. `welt/` mit den Meldungen steht nicht in Git und kommt nicht auf den Server.
- **Ladezeit:** Vor dem ersten Bild laden nur kleine Fassungen der Texturen, die großen folgen im Hintergrund. Sie sind der größte Teil der rund 500 MB eines ersten Besuchs. `tools/compress.ts` legt beim Bau neben jede Datei eine verlustfrei gepackte Fassung (Brotli), der Webserver schickt diese. Texturen tragen eine Prüfsumme im Namen und bleiben im Browser.
- WebGPU braucht https.
