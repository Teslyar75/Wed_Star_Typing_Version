with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix Ukrainian section - remove duplicate prev_card and next_card
old_section = '''    // Review page
    no_review_cards: "Немає карток для повторення",
    review_practice: "ПОВТОРЕННЯ",
    review_tip: "Оцініть себе: 1 — Знову, 2 — Складно, 3 — Добре, 4 — Легко",
    review_complete: "Повторення завершено",
    review_hint_load: "Завантаження карток для повторення...",
    prev_card: "Попер. картка",
    next_card: "Наст. картка",    record_error: "Помилка запису результату",'''

new_section = '''    // Review page
    no_review_cards: "Немає карток для повторення",
    review_practice: "ПОВТОРЕННЯ",
    review_tip: "Оцініть себе: 1 — Знову, 2 — Складно, 3 — Добре, 4 — Легко",
    review_complete: "Повторення завершено",
    review_hint_load: "Завантаження карток для повторення...",
    record_error: "Помилка запису результату",'''

if old_section in content:
    content = content.replace(old_section, new_section)
    with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print('Fixed Ukrainian')
else:
    print('Ukrainian section not found')
    idx = content.find('Review page')
    if idx >= 0:
        print(repr(content[idx:idx+300]))