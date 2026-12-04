with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

ru_start = content.find('ru: {')
en_start = content.find('en: {')
ru_section = content[ru_start:en_start]

# Find exact 'ready:' at start of line (with indentation)
lines = ru_section.split('\n')
for i, line in enumerate(lines):
    stripped = line.strip()
    if stripped.startswith('ready:') and not stripped.startswith('en_book'):
        print(f'Line {i}: {line.strip()}')