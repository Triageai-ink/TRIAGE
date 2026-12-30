import CopyButton from "./CopyButton";

interface CodeBlockProps {
  code: string;
  /** What to show instead of `code`, e.g. with a key hidden. Copying still takes `code`. */
  display?: string;
  /** Shown in the block's header, e.g. a file name. */
  title?: string;
  copyLabel?: string;
  /** Caps the height and scrolls the rest (long JSON). */
  maxHeight?: number;
  className?: string;
}

export default function CodeBlock({ code, display = code, title, copyLabel = "code", maxHeight, className = "" }: CodeBlockProps) {
  return (
    <div className={`ig-code ${className}`.trim()}>
      <div className="ig-code__head">
        <span className="ig-code__title">{title}</span>
        <CopyButton text={code} label={copyLabel} />
      </div>
      <pre className="ig-code__body" style={maxHeight ? { maxHeight } : undefined} tabIndex={0}>
        <code>{display}</code>
      </pre>
    </div>
  );
}
