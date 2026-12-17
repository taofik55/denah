// Dialog kecil yang ramah HP: input angka dengan pilihan, teks panjang, dan notifikasi.

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let toastTimer = 0;
export function toast(msg: string, kind: 'info' | 'warn' | 'error' | 'ok' = 'info', ms = 3200) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), ms);
}

interface Choice {
  label: string;
  value: string;
}

export function promptNumber(opts: {
  title: string;
  label?: string;
  value: number;
  unit?: string;
  hint?: string;
  choices?: Choice[];
  choice?: string;
}): Promise<{ value: number; choice?: string } | null> {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    const choiceHtml = opts.choices
      ? `<div class="seg">${opts.choices
          .map(
            (c) =>
              `<button type="button" data-choice="${esc(c.value)}" class="${c.value === (opts.choice ?? opts.choices![0].value) ? 'on' : ''}">${esc(c.label)}</button>`,
          )
          .join('')}</div>`
      : '';
    wrap.innerHTML = `
      <form class="dialog">
        <h3>${esc(opts.title)}</h3>
        <label class="field"><span>${esc(opts.label ?? 'Panjang')}${opts.unit ? ` (${esc(opts.unit)})` : ''}</span>
          <input name="v" type="number" inputmode="decimal" step="any" value="${Math.round(opts.value * 10) / 10}" required />
        </label>
        ${choiceHtml}
        ${opts.hint ? `<p class="hint">${esc(opts.hint)}</p>` : ''}
        <div class="row end">
          <button type="button" data-act="cancel">Batal</button>
          <button type="submit" class="primary">OK</button>
        </div>
      </form>`;
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form')!;
    const input = form.querySelector('input')!;
    let choice = opts.choice ?? opts.choices?.[0]?.value;
    wrap.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((b) =>
      b.addEventListener('click', () => {
        choice = b.dataset.choice;
        wrap.querySelectorAll('[data-choice]').forEach((x) => x.classList.toggle('on', x === b));
      }),
    );
    const close = (r: { value: number; choice?: string } | null) => {
      wrap.remove();
      resolve(r);
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = parseFloat(input.value.replace(',', '.'));
      if (!Number.isFinite(v) || v <= 0) {
        input.focus();
        return;
      }
      close({ value: v, choice });
    });
    wrap.querySelector('[data-act="cancel"]')!.addEventListener('click', () => close(null));
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close(null);
    });
    wrap.addEventListener('pointerdown', (e) => {
      if (e.target === wrap) close(null);
    });
    setTimeout(() => {
      input.focus();
      input.select();
    }, 30);
  });
}

export function promptText(opts: { title: string; hint?: string; value?: string; okLabel?: string; readonly?: boolean }): Promise<string | null> {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `
      <form class="dialog wide">
        <h3>${esc(opts.title)}</h3>
        ${opts.hint ? `<p class="hint">${esc(opts.hint)}</p>` : ''}
        <textarea rows="12" spellcheck="false" ${opts.readonly ? 'readonly' : ''}>${esc(opts.value ?? '')}</textarea>
        <div class="row end">
          <button type="button" data-act="cancel">${opts.readonly ? 'Tutup' : 'Batal'}</button>
          ${opts.readonly ? '' : `<button type="submit" class="primary">${esc(opts.okLabel ?? 'OK')}</button>`}
        </div>
      </form>`;
    document.body.appendChild(wrap);
    const ta = wrap.querySelector('textarea')!;
    const close = (r: string | null) => {
      wrap.remove();
      resolve(r);
    };
    wrap.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      close(ta.value);
    });
    wrap.querySelector('[data-act="cancel"]')!.addEventListener('click', () => close(null));
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close(null);
    });
    setTimeout(() => {
      ta.focus();
      if (opts.readonly) ta.select();
    }, 30);
  });
}
