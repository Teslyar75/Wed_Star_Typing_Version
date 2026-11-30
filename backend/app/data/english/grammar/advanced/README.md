# Advanced Grammar in Use — снимок для веба

Это синхронизированная копия каталога десктопа
`stamina/english/grammar/advanced` (ветка `agent/pickle/advanced-grammar-c2`,
коммит `7252a27`). Десктоп остаётся источником истины: правила, примеры,
формулировки, упражнения и проверка ответов берутся оттуда без пересказа.

Веб читает этот каталог по умолчанию, чтобы API работал в Docker без соседнего
клона десктопа. Для разработки можно переопределить путь на актуальный десктоп:

```powershell
$env:GRAMMAR_ADVANCED_LESSONS_DIR = "D:\tmp\.wt\st-terra-advanced-c2\stamina\english\grammar\advanced"
```

Обновление снимка после изменений десктопа:

```powershell
Copy-Item "$env:ADV_DESKTOP\stamina\english\grammar\advanced\*" `
  "backend\app\data\english\grammar\advanced" -Force
```
