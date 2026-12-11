/** Общая «ленивая подгрузка» списка слов для экранов «наборы + сканер» (English и иностранные языки).
 *  Десктопный эталон: SetsScannerSplit.CHUNK = 30 карточек за один заход, остальное — по мере прокрутки вниз. */
export const CHUNK = 30;

/** Список докручен почти до низа — пора достраивать следующую порцию. */
export function nearBottom(el: HTMLElement, gap = 48): boolean {
  return el.scrollTop + el.clientHeight >= el.scrollHeight - gap;
}
