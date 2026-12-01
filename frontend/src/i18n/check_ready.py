with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Find the Russian section
ru_start = content.find('ru: {')
en_start = content.find('en: {')
ru_section = content[ru_start:en_start]

# Count exact 'ready:' keys
count = 0
idx = 0
while True:
    idx = ru_section.find('ready:', idx)
    if idx == -1:
        break
    # Check if it's a key (preceded by whitespace/newline and followed by space/quote)
    if idx > 0 and ru_section[idx-1] not in ' \n\t':
        idx += 6
        continue
    # Check it's not part of another key
    after = ru_section[idx+6:idx+20]
    if after.startswith('"') or after.startswith(" "):
        count += 1
        print(f'Found at offset {idx}: {ru_section[idx:idx+80]}')
    idx += 6

print(f'Total ready: keys in Russian: {count}')