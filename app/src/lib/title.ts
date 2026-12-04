/** 最初の見出しを作る。名前が空なら「わたし」にする。 */
export function defaultTitle(displayName: string, topicTitle = "人生を変えた一曲"): string {
  const name = displayName.trim() || "わたし";
  return `${name}の${topicTitle}`;
}
