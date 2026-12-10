// Result cards as images, sized for an Instagram story (1080 x 1920). There is no web API that
// posts to Instagram, so on a phone the image goes to the system share sheet, where the person
// picks Instagram (story, post or message) or any other app. Without file sharing (most
// desktops) the image is saved instead.
import { tr } from '../i18n/index.js';
import { el } from './ui.js';

const W = 1080,
  H = 1920,
  PAD = 96,
  FONT = "'Helvetica Neue', Arial, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif",
  ACCENT = '#ffed00',
  INK = '#ffffff',
  MUTED = '#a3a3a3';

// Splits text into lines no wider than `width` at the current font. Korean has no spaces
// between some words, so a word that is too long is broken by character.
export function wrapText(measure, text, width) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (measure(line + char) > width && line) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

// card: { label, value, title?, lines?: [text], note?, art? }. Every text is already translated.
// `art` is a loaded pixel-art image (96 x 96), drawn whole-pixel above the text.
export function drawCard(canvas, card) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'alphabetic';

  // Brand mark: a yellow block with an F, then the name.
  g.fillStyle = ACCENT;
  g.fillRect(PAD, PAD, 88, 88);
  g.fillStyle = '#000';
  g.font = `900 72px ${FONT}`;
  g.fillText('F', PAD + 20, PAD + 74);
  g.fillStyle = INK;
  g.font = `900 56px ${FONT}`;
  g.fillText('FIRST LAP', PAD + 120, PAD + 66);

  const text = (value, size, color, weight, y, gap = 1.2) => {
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = color;
    const lines = wrapText((t) => g.measureText(t).width, value, W - PAD * 2);
    for (const line of lines) {
      g.fillText(line, PAD, y + size);
      y += size * gap;
    }
    return y;
  };

  let y = 560;
  if (card.art) {
    const scale = 5,
      size = card.art.naturalWidth * scale || 480;
    g.imageSmoothingEnabled = false;
    g.drawImage(card.art, PAD, 232, size, size);
    y = 232 + size + 120;
  }
  g.fillStyle = ACCENT;
  g.fillRect(PAD, y - 40, 120, 12);
  y = text(card.label, 48, ACCENT, 800, y);
  y += 24;
  // The big value shrinks until it fits on one line.
  let size = 260;
  g.font = `900 ${size}px ${FONT}`;
  while (size > 96 && g.measureText(card.value).width > W - PAD * 2) {
    size -= 8;
    g.font = `900 ${size}px ${FONT}`;
  }
  y = text(card.value, size, INK, 900, y, 1.05);
  if (card.title) y = text(card.title, 64, INK, 800, y + 32);
  for (const line of card.lines ?? []) y = text(line, 44, MUTED, 500, y + 20);

  if (card.note) text(card.note, 34, MUTED, 500, H - PAD - 170);
  g.fillStyle = ACCENT;
  g.font = `800 40px ${FONT}`;
  g.fillText(location.host || 'hyrox-first-lap.pages.dev', PAD, H - PAD);
  return canvas;
}

const toBlob = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no image'))), 'image/png'),
  );

// Loads the card's art URL into an image; a card without art, or art that fails to load, is
// drawn with text only.
function loadArt(src) {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

const probe = () => new File([new Uint8Array(1)], 'card.png', { type: 'image/png' });

// True on a phone or tablet that can hand an image to other apps. Desktop browsers can share
// files too, but their share sheet has no Instagram, so a desktop saves the image instead.
export function canShareImage() {
  try {
    if (!matchMedia('(pointer: coarse)').matches) return false;
    return Boolean(navigator.canShare?.({ files: [probe()] }));
  } catch {
    return false;
  }
}

// Hands the image to the share sheet (phones) or saves it. Returns 'image', 'download', or null
// when the person closed the share sheet. Called straight from a tap, with the file ready, so
// Safari still counts it as the person's own action.
async function deliver(blob, file) {
  if (canShareImage()) {
    try {
      await navigator.share({ files: [file] });
      return 'image';
    } catch (error) {
      if (error?.name === 'AbortError') return null;
    }
  }
  const url = URL.createObjectURL(blob),
    link = el('a', { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'download';
}

// Shows the card first, then shares or saves it from the preview. Resolves to 'image',
// 'download', or null when the person closed the preview without sharing.
export async function shareCard(card, name = 'first-lap') {
  const art = await loadArt(card.art),
    canvas = drawCard(document.createElement('canvas'), { ...card, art }),
    blob = await toBlob(canvas),
    file = new File([blob], `${name}.png`, { type: 'image/png' }),
    label = 'Share image';
  return new Promise((resolve, reject) => {
    const main = el('button', { type: 'button' }, tr(label)),
      close = el('button', { type: 'button', class: 'secondary' }, tr('Close')),
      dialog = el(
        'dialog',
        { class: 'card-dialog card-preview', 'aria-label': tr('Image preview') },
        el('h2', {}, tr('Image preview')),
        canvas,
        canShareImage()
          ? null
          : el('p', { class: 'training-hint' }, tr('Save it, then post it from your phone.')),
        el('div', { class: 'card-actions' }, main, close),
      );
    let result = null;
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    close.onclick = () => dialog.close();
    main.onclick = async () => {
      main.disabled = true;
      try {
        result = await deliver(blob, file);
      } catch (error) {
        dialog.close();
        return reject(error);
      }
      main.disabled = false;
      // A closed share sheet keeps the preview open, so the person can try again.
      if (result) dialog.close();
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}

// A button that shares the card from getCard() (null when there is nothing to share).
// done(method) runs after a share or save, failed() when making the image fails.
export function cardButton(getCard, { name, done = () => {}, failed = () => {}, className = '' }) {
  const label = 'Share image';
  const button = el(
    'button',
    { type: 'button', class: className },
    el('span', { 'data-i18n': label }, tr(label)),
  );
  button.onclick = async () => {
    const card = getCard();
    if (!card) return;
    try {
      const method = await shareCard(card, name);
      if (method) done(method);
    } catch {
      failed();
    }
  };
  return button;
}
