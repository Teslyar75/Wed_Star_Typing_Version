/** Поиск композиции на YouTube по названию — тот же адрес, что на десктопе. */
export function youtubeUrl(title: string): string {
  return `https://www.youtube.com/results?${new URLSearchParams({ search_query: title })}`;
}
