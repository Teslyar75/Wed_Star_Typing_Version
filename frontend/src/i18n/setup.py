import re

with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Find the position of try_again and add after it
old_marker = '    try_again: "попробуй ещё раз",\n'
new_section = '''    try_again: "попробуй ещё раз",

    // Review page
    no_review_cards: "Нет карт для повторения",
    review_practice: "РЕПЕТИЦИЯ",
    review_tip: "Оцените себя: 1 — Снова, 2 — Сложно, 3 — Хорошо, 4 — Легко",
    review_complete: "Повторение завершено",
    review_hint_load: "Загрузка карт для повторения...",
    prev_card: "Пред. карточка",
    next_card: "След. карточка",'''

if old_marker in content:
    content = content.replace(old_marker, new_section)
    with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print('Success')
else:
    print('Marker not found')
