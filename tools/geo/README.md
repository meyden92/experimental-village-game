# Geodaten

`tools/geo/build.sh` (oder `npm run geo`) lädt die amtlichen Geodaten der Gemeinde Karlshuld und erzeugt daraus alle Kacheln in `public/world/`. Das Format beschreibt [`docs/datenformate.md`](../../docs/datenformate.md).

Voraussetzungen: Python 3.13, `curl`, rund 15 GB freier Platz und 16 GB Arbeitsspeicher. Das Skript legt eine eigene Python-Umgebung in `.venv` an. Der erste Lauf lädt rund 12 GB und rechnet auf vier Kernen etwa 15 Minuten; danach werden fertige Schritte übersprungen. Einzelne Kacheln: `tools/geo/build.sh -3_-2 -3_-3`.

| Datei | Aufgabe |
| :-- | :-- |
| `fetch.py` | Rohdaten laden, Prüfsummen vergleichen |
| `prepare.py` | Schritte für das ganze Gebiet: Gebäude, Flurstücke, Laserdaten, Farbausgleich des Luftbilds |
| `roads.py` | Straßen und Gräben auf Luftbild und Gelände einpassen, Breiten messen |
| `tiles.py` | die vier Dateien je Kachel und `index.json` schreiben |
| `check.py` | Lage der fertigen Kacheln gegen die Befliegung messen, mögliche fehlende Gebäude auflisten |
| `overlay.py` | Kacheln über das Luftbild zeichnen, zum Ansehen |

Zwischenstände liegen in `data/raw/work/`. Nach Änderungen an `prepare.py` oder `roads.py` die betroffene `.pkl`-Datei dort löschen; `tiles.py` rechnet immer neu.

## Woher was kommt

| Inhalt | Quelle | Sicherheit |
| :-- | :-- | :-- |
| Gelände | DGM1, Dezember 2022 | gemessen |
| Gebäude, Dachform, Höhen, Adressen | LoD2, Grundrisse Januar 2026 | amtlich |
| 27 Neubauten ohne LoD2-Modell | `new_buildings.json` (von Hand am Luftbild ausgesucht), Form aus dem Oberflächenmodell | Lage und Höhe gemessen, ohne Adresse |
| Geschosse | LoD2, sonst aus der Traufhöhe | teils geschätzt |
| Dachfarbe | Luftbild Mai 2026 | gemessen |
| Solaranlagen | Luftbild | erkannt; Dachgauben im Schatten werden manchmal verwechselt, Anlagen auf dunklen Dächern fehlen teils |
| Flurstücke | Parzellarkarte, aus dem Kartenbild vektorisiert | auf etwa 0,3 m genau |
| Nutzung der Flurstücke | Tatsächliche Nutzung (ALKIS) | amtlich |
| Straßenverlauf | OpenStreetMap, auf das Luftbild verschoben | gemessen |
| Fahrbahn- und Gehwegbreite | Infrarotbild und Flurstück; Bordsteine aus dem Helligkeitssprung | gemessen, Gehwege teils geschätzt |
| Bäume | amtliche Einzelbäume, ergänzt aus Oberflächenmodell und Infrarotbild | Lage und Höhe gemessen |
| Nadel- oder Laubbaum | Laserdaten ohne Laub: Nadelbäume bleiben dicht | geschätzt |
| Hecken, Sträucher | Oberflächenmodell und Infrarotbild | erkannt, niedrige Hecken unter 0,6 m fehlen |
| Bodenarten | Infrarotbild, Farbe, Nutzung | Grün oder befestigt sicher; Asphalt, Pflaster und Kies geschätzt |

Zäune, Tore und Mauern stehen in keiner Quelle.

## Quellenangaben

Geobasisdaten: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de), Daten verändert. Straßen, Wege und Gräben: © OpenStreetMap-Mitwirkende, [ODbL](https://www.openstreetmap.org/copyright), über Overture Maps. Beide Angaben stehen auch in `index.json` und müssen im Spiel sichtbar sein.
