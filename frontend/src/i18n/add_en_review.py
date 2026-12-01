with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Find English try_again and add after it
old_marker = '    try_again: "try again",\n'
new_section = '''    try_again: "try again",

    // Review page
    no_review_cards: "No cards for review",
    review_practice: "REVIEW",
    review_tip: "Rate yourself: 1 — Again, 2 — Hard, 3 — Good, 4 — Easy",
    review_complete: "Review complete",
    review_hint_load: "Loading review cards...",
    prev_card: "Prev card",
    next_card: "Next card",'''

if old_marker in content:
    content = content.replace(old_marker, new_section)
    with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print('Success')
else:
    print('Marker not found')
    idx = content.find('try_again: "try again"')
    if idx >= 0:
        print(f'Found at {idx}: {repr(content[idx:idx+50])}')