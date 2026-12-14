export interface ArcadeSelectOption {
  value: string;
  label: string;
}

export interface RenderArcadeSelectParams {
  className?: string;
  dataAttr: string;
  value: string;
  options: readonly ArcadeSelectOption[];
}

const CHEVRON_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6l4.5 4.5L12.5 6"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>`;

let activeMenuEl: HTMLElement | null = null;
let activeTriggerEl: HTMLElement | null = null;
let activeCleanup: (() => void) | null = null;

export function closeActiveArcadeSelect(): void {
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }
  if (activeMenuEl) {
    activeMenuEl.remove();
    activeMenuEl = null;
  }
  if (activeTriggerEl) {
    activeTriggerEl.classList.remove('is-open');
    activeTriggerEl.setAttribute('aria-expanded', 'false');
    activeTriggerEl = null;
  }
}

export function renderArcadeSelectHtml(params: RenderArcadeSelectParams): string {
  const selected =
    params.options.find((o) => o.value === params.value) ?? params.options[0] ?? { value: '', label: '' };
  const encodedOptions = encodeURIComponent(JSON.stringify(params.options));
  const extraCls = params.className ? ` ${params.className}` : '';

  return `
    <button
      type="button"
      class="arcade-select-trigger${extraCls}"
      ${params.dataAttr}
      data-arcade-select="1"
      data-arcade-value="${escapeAttr(selected.value)}"
      data-arcade-options="${encodedOptions}"
      aria-haspopup="listbox"
      aria-expanded="false"
    >
      <span class="arcade-select-label">${escapeHtml(selected.label)}</span>
      <span class="arcade-select-arrow" aria-hidden="true">${CHEVRON_SVG}</span>
    </button>
  `;
}

export function bindArcadeSelects(
  container: HTMLElement,
  selector: string,
  onChange: (trigger: HTMLElement, value: string) => void
): void {
  container.querySelectorAll<HTMLElement>(selector).forEach((trigger) => {
    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (activeTriggerEl === trigger) {
        closeActiveArcadeSelect();
        return;
      }

      closeActiveArcadeSelect();

      let options: ArcadeSelectOption[] = [];
      try {
        options = JSON.parse(decodeURIComponent(trigger.dataset.arcadeOptions || '[]'));
      } catch {
        options = [];
      }
      if (options.length === 0) return;

      const currentVal = trigger.dataset.arcadeValue ?? '';
      const rect = trigger.getBoundingClientRect();
      const menu = document.createElement('div');
      menu.className = 'arcade-select-menu';
      menu.setAttribute('role', 'listbox');

      menu.innerHTML = options
        .map((opt) => {
          const isSelected = opt.value === currentVal;
          return `
            <button
              type="button"
              role="option"
              aria-selected="${isSelected ? 'true' : 'false'}"
              class="arcade-select-option ${isSelected ? 'is-selected' : ''}"
              data-opt-val="${escapeAttr(opt.value)}"
            >
              <span class="arcade-select-opt-text">${escapeHtml(opt.label)}</span>
              ${isSelected ? `<span class="arcade-select-check">${CHECK_SVG}</span>` : ''}
            </button>
          `;
        })
        .join('');

      document.body.appendChild(menu);

      // Position cleanly below trigger, expanding horizontally so full option labels stay visible!
      const minW = Math.max(rect.width, 230);
      const maxW = Math.min(390, window.innerWidth - 20);
      menu.style.minWidth = `${Math.round(minW)}px`;
      menu.style.maxWidth = `${Math.round(maxW)}px`;
      menu.style.width = 'max-content';

      const actualWidth = Math.min(maxW, Math.max(minW, menu.getBoundingClientRect().width));
      const maxH = 264;
      const spaceBelow = window.innerHeight - rect.bottom - 14;
      const spaceAbove = rect.top - 14;
      const openUpward = spaceBelow < Math.min(maxH, options.length * 38 + 16) && spaceAbove > spaceBelow;
      const left = Math.max(10, Math.min(window.innerWidth - actualWidth - 10, rect.left));

      menu.style.width = `${Math.round(actualWidth)}px`;
      menu.style.left = `${Math.round(left)}px`;
      if (openUpward) {
        menu.style.bottom = `${Math.round(window.innerHeight - rect.top + 6)}px`;
        menu.style.maxHeight = `${Math.max(120, Math.min(maxH, spaceAbove))}px`;
      } else {
        menu.style.top = `${Math.round(rect.bottom + 6)}px`;
        menu.style.maxHeight = `${Math.max(120, Math.min(maxH, spaceBelow))}px`;
      }

      // Scroll currently selected option into view smoothly
      const selectedBtn = menu.querySelector<HTMLElement>('.arcade-select-option.is-selected');
      selectedBtn?.scrollIntoView({ block: 'nearest' });

      trigger.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      activeMenuEl = menu;
      activeTriggerEl = trigger;

      menu.querySelectorAll<HTMLButtonElement>('[data-opt-val]').forEach((optBtn) => {
        optBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const nextVal = optBtn.dataset.optVal ?? '';
          const matched = options.find((o) => o.value === nextVal);
          trigger.dataset.arcadeValue = nextVal;
          const lbl = trigger.querySelector('.arcade-select-label');
          if (lbl && matched) lbl.textContent = matched.label;
          closeActiveArcadeSelect();
          onChange(trigger, nextVal);
        });
      });

      const onDocClick = (ev: MouseEvent) => {
        const target = ev.target as Node | null;
        if (target && (menu.contains(target) || trigger.contains(target))) return;
        closeActiveArcadeSelect();
      };
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          ev.stopPropagation();
          closeActiveArcadeSelect();
        }
      };
      const onResize = () => closeActiveArcadeSelect();

      document.addEventListener('mousedown', onDocClick, true);
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('resize', onResize);

      activeCleanup = () => {
        document.removeEventListener('mousedown', onDocClick, true);
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('resize', onResize);
      };
    });
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str: string): string {
  return escapeHtml(str);
}
