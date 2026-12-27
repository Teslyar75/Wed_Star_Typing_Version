/** Разметка текстов курса — та же, что понимает десктоп: ##, списки, ```код```, **жирный**, `код`, таблицы. */
import { Fragment, type ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*.+?\*\*|`[^`]+`)/g).map((part, i) => {
    if (/^\*\*.+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export default function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!;
    const from = i;
    const take = (test: (row: string) => boolean): string[] => {
      const rows: string[] = [];
      while (i < lines.length && test(lines[i]!)) rows.push(lines[i++]!);
      return rows;
    };
    if (line.startsWith("```")) {
      i += 1;
      const rows = take((row) => !row.startsWith("```"));
      i += 1;
      out.push(<pre key={from}><code>{rows.join("\n")}</code></pre>);
    } else if (line.startsWith("## ")) {
      i += 1;
      out.push(<h4 key={from}>{line.slice(3)}</h4>);
    } else if (/^(- |\d+\. )/.test(line)) {
      const ordered = !line.startsWith("- ");
      const items = take((row) => (ordered ? /^\d+\. /.test(row) : row.startsWith("- ")))
        .map((row, k) => <li key={k}>{inline(row.replace(/^(- |\d+\. )/, ""))}</li>);
      out.push(ordered ? <ol key={from}>{items}</ol> : <ul key={from}>{items}</ul>);
    } else if (line.startsWith("|")) {
      const [head, , ...rows] = take((row) => row.startsWith("|")).map((row) => row.split("|").slice(1, -1).map((c) => c.trim()));
      out.push(
        <table key={from}>
          <thead><tr>{head!.map((cell, k) => <th key={k}>{inline(cell)}</th>)}</tr></thead>
          <tbody>{rows.map((row, r) => <tr key={r}>{row.map((cell, k) => <td key={k}>{inline(cell)}</td>)}</tr>)}</tbody>
        </table>,
      );
    } else if (!line.trim()) {
      i += 1;
    } else {
      const rows = take((row) => Boolean(row.trim()) && !/^(```|## |- |\d+\. |\|)/.test(row));
      out.push(<p key={from}>{rows.flatMap((row, k) => (k ? [" ", ...inline(row)] : inline(row)))}</p>);
    }
  }
  return <div className="course-md">{out}</div>;
}
