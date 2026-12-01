with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Find Ukrainian try_again and add after it
old_marker = '    try_again: "спробуй ще раз",\n'
new_section = '''    try_again: "спробуй ще раз",

    // Review page
    no_review_cards: "Немає карток для повторення",
    review_practice: "ПОВТОРЕННЯ",
    review_tip: "Оцініть себе: 1 — Знову, 2 — Складно, 3 — Добре, 4 — Легко",
    review_complete: "Повторення завершено",
    review_hint_load: "Завантаження карток для повторення...",
    prev_card: "Попер. картка",
    next_card: "Наст. картка",'''

if old_marker in content:
    content = content.replace(old_marker, new_section)
    with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print('Success')
else:
    print('Marker not found')
    idx = content.find('try_again: "спробуй ще раз"')
    if idx >= 0:
        print(f'Found at {idx}: {repr(content[idx:idx+50])}')