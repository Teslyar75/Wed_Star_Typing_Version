with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Find German set_hotkeys and add after it
old_marker = '''    set_hotkeys:
      "Hotkeys: F1 Hilfe (Tab/Pfeile) · F5 neu · Esc Pause · F9 Sound · Ctrl+K Befehle · Ctrl+1…9 Bereiche · F6 Kopf/Inhalt",
  },'''

new_section = '''    set_hotkeys:
      "Hotkeys: F1 Hilfe (Tab/Pfeile) · F5 neu · Esc Pause · F9 Sound · Ctrl+K Befehle · Ctrl+1…9 Bereiche · F6 Kopf/Inhalt",

    // Review page
    no_review_cards: "Keine Karten für Wiederholung",
    review_practice: "WIEDERHOLUNG",
    review_tip: "Selbstbewertung: 1 — Wiederholen, 2 — Schwer, 3 — Gut, 4 — Leicht",
    review_complete: "Wiederholung abgeschlossen",
    review_hint_load: "Lade Wiederholungskarten…",
    prev_card: "Vorherige Karte",
    next_card: "Nächste Karte",
  },'''

if old_marker in content:
    content = content.replace(old_marker, new_section)
    with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print('Success')
else:
    print('Marker not found')