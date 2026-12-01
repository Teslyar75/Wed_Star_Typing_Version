with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix the merged line
content = content.replace(
    '    next_card: "След. карточка",    record_error: "Ошибка записи результата",',
    '    next_card: "След. карточка",\n    record_error: "Ошибка записи результата",'
)

with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
    f.write(content)
print('Fixed')