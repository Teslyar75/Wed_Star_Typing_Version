/** Все показания мостика одной строкой (stamina/bridge_layouts.StatLine): «Неон-Сити» и «Сад дзен». */

export type Stat = { key: string; title: string; value: string; color?: string };

export default function StatLine({ stats, quiet }: { stats: Stat[]; quiet: boolean }) {
  return (
    <dl className={`stat-line ${quiet ? "quiet" : ""}`}>
      {stats.map((s) => (
        <div key={s.key}>
          <dt>{s.title}</dt>
          <dd style={quiet ? undefined : { color: s.color }}>{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}
