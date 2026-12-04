with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix Russian section - remove duplicate prev_card and next_card
old_section = '''    // Review page
    no_review_cards: "Нет карт для повторения",
    review_practice: "РЕПЕТИЦИЯ",
    review_tip: "Оцените себя: 1 — Снова, 2 — Сложно, 3 — Хорошо, 4 — Легко",
    review_complete: "Повторение завершено",
    review_hint_load: "Загрузка карт для повторения...",
    prev_card: "Пред. карточка",
    next_card: "След. карточка",
    record_error: "Ошибка записи результата",'''

new_section = '''    // Review page
    no_review_cards: "Нет карт для повторения",
    review_practice: "РЕПЕТИЦИЯ",
    review_tip: "Оцените себя: 1 — Снова, 2 — Сложно, 3 — Хорошо, 4 — Легко",
    review_complete: "Повторение завершено",
    review_hint_load: "Загрузка карт для повторения...",
    record_error: "Ошибка записи результата",'''

if old_section in content:
    content = content.replace(old_section, new_section)
    with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print('Fixed Russian')
else:
    print('Russian section not found')