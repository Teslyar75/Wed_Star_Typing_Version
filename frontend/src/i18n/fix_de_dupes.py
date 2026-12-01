with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix German section - remove duplicate prev_card and next_card
old_section = '''    // Review page
    no_review_cards: "Keine Karten für Wiederholung",
    review_practice: "WIEDERHOLUNG",
    review_tip: "Selbstbewertung: 1 — Wiederholen, 2 — Schwer, 3 — Gut, 4 — Leicht",
    review_complete: "Wiederholung abgeschlossen",
    review_hint_load: "Lade Wiederholungskarten…",
    prev_card: "Vorherige Karte",
    next_card: "Nächste Karte",
  },'''

new_section = '''    // Review page
    no_review_cards: "Keine Karten für Wiederholung",
    review_practice: "WIEDERHOLUNG",
    review_tip: "Selbstbewertung: 1 — Wiederholen, 2 — Schwer, 3 — Gut, 4 — Leicht",
    review_complete: "Wiederholung abgeschlossen",
    review_hint_load: "Lade Wiederholungskarten…",
  },'''

if old_section in content:
    content = content.replace(old_section, new_section)
    with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print('Fixed German')
else:
    print('German section not found')
    idx = content.find('Review page')
    if idx >= 0:
        print(repr(content[idx:idx+300]))