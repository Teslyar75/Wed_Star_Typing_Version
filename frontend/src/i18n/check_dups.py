with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Find Russian section
ru_start = content.find('ru: {')
en_start = content.find('en: {')
ru_section = content[ru_start:en_start]

# Count ready: in Russian section
count = 0
idx = 0
while True:
    idx = ru_section.find('ready:', idx)
    if idx == -1:
        break
    # Check it's a key (preceded by whitespace/newline/tab)
    if idx > 0 and ru_section[idx-1] not in ' \n\t,':
        idx += 6
        continue
    # Check it's a key not a value
    after = ru_section[idx+6:idx+30]
    if after.lstrip().startswith('"') or after.lstrip().startswith("'"):
        count += 1
        print(f'Found at offset {idx}: {ru_section[idx:idx+80]}')
    idx += 6

print(f'Total ready: in Russian: {count}')

# Also check English section for match_score
en_start = content.find('en: {')
uk_start = content.find('uk: {')
en_section = content[en_start:uk_start]

count = 0
idx = 0
while True:
    idx = en_section.find('match_score:', idx)
    if idx == -1:
        break
    if idx > 0 and en_section[idx-1] not in ' \n\t,':
        idx += 12
        continue
    after = en_section[idx+12:idx+40]
    if after.lstrip().startswith('"') or after.lstrip().startswith("'"):
        count += 1
        print(f'match_score Found at offset {idx}: {en_section[idx:idx+80]}')
    idx += 12

print(f'Total match_score in English: {count}')

# Check Ukrainian section for ready
uk_start = content.find('uk: {')
de_start = content.find('de: {')
uk_section = content[uk_start:de_start]

count = 0
idx = 0
while True:
    idx = uk_section.find('ready:', idx)
    if idx == -1:
        break
    if idx > 0 and uk_section[idx-1] not in ' \n\t,':
        idx += 6
        continue
    after = uk_section[idx+6:idx+30]
    if after.lstrip().startswith('"') or after.lstrip().startswith("'"):
        count += 1
        print(f'uk ready Found at offset {idx}: {uk_section[idx:idx+80]}')
    idx += 6

print(f'Total ready: in Ukrainian: {count}')