with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix English section - remove duplicate prev_card and next_card
old_section = '''    // Review page
    no_review_cards: "No cards for review",
    review_practice: "REVIEW",
    review_tip: "Rate yourself: 1 — Again, 2 — Hard, 3 — Good, 4 — Easy",
    review_complete: "Review complete",
    review_hint_load: "Loading review cards...",
    prev_card: "Prev card",
    next_card: "Next card",    record_error: "Record error",'''

new_section = '''    // Review page
    no_review_cards: "No cards for review",
    review_practice: "REVIEW",
    review_tip: "Rate yourself: 1 — Again, 2 — Hard, 3 — Good, 4 — Easy",
    review_complete: "Review complete",
    review_hint_load: "Loading review cards...",
    record_error: "Record error",'''

if old_section in content:
    content = content.replace(old_section, new_section)
    with open('D:\\Star_Typing\\web_star_typing\\frontend\\src\\i18n\\setup.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print('Fixed English')
else:
    print('English section not found')
    # Show what we have
    idx = content.find('Review page')
    if idx >= 0:
        print(repr(content[idx:idx+300]))