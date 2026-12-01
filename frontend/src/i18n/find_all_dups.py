with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    lines = f.readlines()

# Parse the file to find all keys in each language section
sections = {
    'ru': {'start': None, 'end': None, 'keys': {}},
    'en': {'start': None, 'end': None, 'keys': {}},
    'uk': {'start': None, 'end': None, 'keys': {}},
    'de': {'start': None, 'end': None, 'keys': {}},
}

current_section = None
for i, line in enumerate(lines):
    stripped = line.strip()
    
    # Check for section starts
    if stripped.startswith('ru: {'):
        current_section = 'ru'
        sections['ru']['start'] = i
    elif stripped.startswith('en: {'):
        current_section = 'en'
        sections['en']['start'] = i
    elif stripped.startswith('uk: {'):
        current_section = 'uk'
        sections['uk']['start'] = i
    elif stripped.startswith('de: {'):
        current_section = 'de'
        sections['de']['start'] = i
    
    # Check for section ends
    elif stripped == '},' and current_section:
        sections[current_section]['end'] = i
        current_section = None
    
    # Extract keys within sections
    elif current_section and ':' in stripped and not stripped.startswith('//'):
        # This is a key-value pair
        key = stripped.split(':')[0].strip()
        if key:
            if key in sections[current_section]['keys']:
                sections[current_section]['keys'][key].append(i)
            else:
                sections[current_section]['keys'][key] = [i]

# Report duplicates
for lang, data in sections.items():
    print(f"\n=== {lang.upper()} section (lines {data['start']} - {data['end']}) ===")
    dups = {k: v for k, v in data['keys'].items() if len(v) > 1}
    if dups:
        for key, line_nums in dups.items():
            print(f"  DUPLICATE: {key} at lines {line_nums}")
    else:
        print(f"  No duplicates found")
    print(f"  Total unique keys: {len(data['keys'])}")