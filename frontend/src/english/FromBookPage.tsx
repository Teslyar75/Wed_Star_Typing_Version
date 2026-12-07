/** ИЗ КНИГИ (Английский) — хаб и практика предложений RU → EN (паритет pages_book.py). */
import BookCardsView from "./BookCardsView";

type Props = {
  onPractice: () => void;
  onDuck?: (on: boolean) => void;
  ttsRate?: number;
};

export default function FromBookPage({ onPractice, onDuck, ttsRate = 1 }: Props) {
  return (
    <BookCardsView
      apiBase="/api/english"
      speechLang="en-US"
      className="en-from-book"
      ttsRate={ttsRate}
      onDuck={onDuck}
      onPracticeWords={onPractice}
    />
  );
}
