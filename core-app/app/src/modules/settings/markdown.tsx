import { Fragment, type ReactNode } from 'react';

/**
 * 极简安全 Markdown 预览（不使用 dangerouslySetInnerHTML，不执行任何 HTML）。
 * 支持：# 标题、**粗体**、*斜体*、`行内代码`、```代码块```、- 列表、1. 列表、[链接](url)、段落。
 * 原始 HTML 一律按纯文本显示，并在预览上方提示（后端渲染可能与此不同）。
 */

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${keyBase}-${i++}`;
    if (t.startsWith('**')) out.push(<strong key={k}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith('`')) out.push(<code key={k} className="kbq-s-code">{t.slice(1, -1)}</code>);
    else if (t.startsWith('[')) {
      const mm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t);
      const href = mm?.[2] ?? '';
      const safe = /^(https?:|mailto:|\/)/i.test(href) ? href : undefined;
      out.push(
        safe ? (
          <a key={k} href={safe} target="_blank" rel="noreferrer noopener">
            {mm?.[1]}
          </a>
        ) : (
          <span key={k}>{mm?.[1]}</span>
        ),
      );
    } else out.push(<em key={k}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function MarkdownPreview({ source, empty = '（空）' }: { source: string; empty?: string }) {
  const src = source.replace(/\r\n/g, '\n');
  if (!src.trim()) return <p className="kbq-s-muted">{empty}</p>;
  const lines = src.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={key++} className="kbq-s-pre">
          <code>{buf.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const lvl = h[1].length;
      const content = inline(h[2], `h${key}`);
      blocks.push(
        <Fragment key={key++}>
          {lvl === 1 ? <h3 className="kbq-s-md-h1">{content}</h3> : lvl === 2 ? <h4 className="kbq-s-md-h2">{content}</h4> : <h5 className="kbq-s-md-h3">{content}</h5>}
        </Fragment>,
      );
      i++;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\s*\d+\.\s+/.test(lines[i]) : /^\s*[-*]\s+/.test(lines[i]))) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
        i++;
      }
      const lis = items.map((it, n) => <li key={n}>{inline(it, `l${key}-${n}`)}</li>);
      blocks.push(ordered ? <ol key={key++}>{lis}</ol> : <ul key={key++}>{lis}</ul>);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*[-*]\s|\s*\d+\.\s)/.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={key++}>{inline(para.join(' '), `p${key}`)}</p>);
  }
  return <div className="kbq-s-md">{blocks}</div>;
}
