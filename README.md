# Energie-Bilanz

Monatsbilanz mit Vormonat/Vorjahr/Durchschnitt, SOLL/IST, Speicher und Finanzen

![Energie-Bilanz](images/energie-bilanz-karte.png)

Die Sensoren (PV, Netzbezug, Einspeisung, Batterie …) sind nicht vorbelegt und werden in der Kartenkonfiguration oder im Karten-Editor angegeben.

## Installation

### Über den Marketplace (Home Assistant 2026.11 und neuer)

1. **Einstellungen** → **Marketplace** → **Aus Link hinzufügen**.
2. Die Adresse dieses Repositorys eintragen, Kategorie **Dashboard**.
3. **Energie-Bilanz** installieren. Die Ressource wird dabei automatisch eingetragen.

### Über HACS (ältere Versionen)

**HACS** → ⋮ → **Benutzerdefinierte Repositories** → Adresse dieses Repositorys, Typ **Dashboard** → installieren.

### Manuell

`energie-bilanz-karte.js` nach `/config/www/` kopieren und unter **Einstellungen** → **Dashboards** → ⋮ → **Ressourcen**
als JavaScript-Modul `/local/energie-bilanz-karte.js` eintragen.

## Verwendung

```yaml
type: custom:energie-bilanz-karte
```

## Konfiguration

```
Energie-Bilanz-Karte: Monatsliste mit Bilanz, Vergleich Vormonat/Vorjahr/Durchschnitt,
SOLL/IST (Durchschnitt gleicher Monat der Vorjahre), PV-Verteilung, Speicher, Finanzen.
  type: custom:energie-bilanz-karte
  ab: "2024-01"   # optional, erster Monat
```

## Sensoren

Geeignet sind alle Energiezähler mit Langzeitstatistik (`state_class: total_increasing` oder `total`),
egal ob in Wh, kWh, MWh oder GJ – Home Assistant rechnet die Werte für die Karte auf kWh um.
Leistungssensoren (W) passen nicht; die Karte zeigt dann einen Hinweis.

```yaml
type: custom:energie-bilanz-karte
pv: sensor.pv_energie
bezug: sensor.netzbezug_energie
einspeisung: sensor.einspeisung_energie
laden: sensor.batterie_geladen      # optional
entladen: sensor.batterie_entladen  # optional
ab: "2024-01"
batterie_kwh: 10
preis_bezug: 0.30          # €/kWh
preis_einspeisung: 0.08    # €/kWh
```

## Lizenz

MIT
