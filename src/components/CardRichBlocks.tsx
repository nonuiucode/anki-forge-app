import { parseMnemonicDisplay, splitRichParagraphs } from '../engine/cardText';
import { Icon } from './Icons';

export function ExplanationContent({ text }: { text: string }) {
  const paras = splitRichParagraphs(text);
  if (paras.length === 0) return null;
  return (
    <div className="explanation-paras">
      {paras.map((para, idx) => (
        <p key={idx} className="explanation-p">
          {para}
        </p>
      ))}
    </div>
  );
}

export function MnemonicContent({
  text,
  compact = false,
}: {
  text: string;
  compact?: boolean;
}) {
  const parsed = parseMnemonicDisplay(text);
  if (!parsed.badge && parsed.paragraphs.length === 0) return null;
  return (
    <div className={compact ? 'mnemonic-body is-compact' : 'mnemonic-body'}>
      {parsed.badge && (
        <div className="mnemonic-badge-row">
          <span className={`mnemonic-badge is-${parsed.tone}`}>{parsed.badge}</span>
        </div>
      )}
      <div className="mnemonic-paras">
        {parsed.paragraphs.map((p, idx) => (
          <p key={idx} className="mnemonic-p">
            {p}
          </p>
        ))}
      </div>
    </div>
  );
}

export function ExplanationMediaGallery({
  files,
  mediaUrls,
  onOpenLightbox,
  compact = false,
}: {
  files: string[] | undefined;
  mediaUrls: Map<string, string>;
  onOpenLightbox: (src: string) => void;
  compact?: boolean;
}) {
  const resolved = (files ?? [])
    .map((name) => ({ name, src: mediaUrls.get(name) }))
    .filter((item): item is { name: string; src: string } => Boolean(item.src));

  if (resolved.length === 0) return null;

  return (
    <div className={compact ? 'exp-media-section is-compact' : 'exp-media-section'}>
      <div className="exp-media-head">
        <Icon name="maximize" size={12} />
        <span>解析图解 · 点击放大 / 双指缩放</span>
      </div>
      <div className="exp-media-list">
        {resolved.map(({ name, src }) => (
          <button
            key={name}
            type="button"
            className="media-thumb-btn exp-media-btn"
            aria-label="点击放大查看解析图解"
            onClick={() => onOpenLightbox(src)}
          >
            <img src={src} alt={name} className="media-thumb exp-media-thumb" />
            <span className="media-zoom-badge">
              <Icon name="maximize" size={12} />
              放大图解
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
