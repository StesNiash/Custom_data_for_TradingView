(function () {
  'use strict';

  // ─── Message handler ─────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'apply-data') {
      handleApply(msg.indicatorName, msg.data)
        .then((r) => sendResponse({ success: true, ...r }))
        .catch((e) => sendResponse({ success: false, error: e.message }));
      return true;
    }
  });

  // ─── Main ────────────────────────────────────────────────────

  async function handleApply(name, raw) {
    const dataStr = formatData(raw);
    if (!dataStr) throw new Error('No data provided');

    await openSettings(name);

    const dialog = await waitForDialog(6000);
    if (!dialog)
      throw new Error(
        'Settings dialog not found.\n\n' +
          '1. Make sure "' + name + '" is added to the chart\n' +
          '2. Click the gear icon next to it in the legend\n' +
          '3. Click Apply in the extension popup again'
      );

    clickTab(dialog, 'Inputs');
    await sleep(300);

    const filled = fillInput(dialog, dataStr);
    if (!filled) throw new Error('Could not find the data input field in the dialog');

    await sleep(200);

    const ok = clickOk(dialog);
    if (!ok) throw new Error('Could not find the OK button');

    const count = dataStr.split(',').length;
    return { message: count + ' values applied to "' + name + '"' };
  }

  // ─── Data formatting ─────────────────────────────────────────

  function formatData(raw) {
    if (!raw) return '';
    raw = raw.trim();
    if (!raw) return '';

    if (raw.includes(','))
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .join(',');

    if (raw.includes('\n'))
      return raw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .join(',');

    if (raw.includes(' '))
      return raw
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .join(',');

    return raw;
  }

  // ─── Find indicator & open settings ──────────────────────────

  async function openSettings(name) {
    const found =
      findByDataAttr(name) ||
      findByTextContent(name) ||
      findByAriaLabel(name);

    if (found) return;

    const viaApi = await tryApiOpenSettings(name);
    if (viaApi) return;

    throw new Error(
      'Indicator "' +
        name +
        '" not found.\n\nAdd it to the chart first, then try again.'
    );
  }

  function findByDataAttr(name) {
    const el = document.querySelector('[data-name="' + CSS.escape(name) + '"]');
    if (!el) return false;
    return clickSettingsBtn(el);
  }

  function findByTextContent(name) {
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      null,
      false
    );
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent.trim();
      if (text === name || text.startsWith(name + ' ') || text.startsWith(name + '\n')) {
        let parent = node.parentElement;
        for (let depth = 0; depth < 6 && parent; depth++) {
          if (clickSettingsBtn(parent)) return true;
          parent = parent.parentElement;
        }
      }
    }
    return false;
  }

  function findByAriaLabel(name) {
    const el = document.querySelector(
      '[aria-label*="' + CSS.escape(name) + '"], [title*="' + CSS.escape(name) + '"]'
    );
    if (!el) return false;
    return clickSettingsBtn(el);
  }

  function clickSettingsBtn(container) {
    const btn = findSettingsButton(container);
    if (btn) {
      btn.click();
      return true;
    }
    return false;
  }

  function findSettingsButton(container) {
    // 1 — aria-label
    let btn = container.querySelector('[aria-label*="Settings" i], [aria-label*="settings" i]');
    if (btn) return btn;

    // 2 — class name
    btn = container.querySelector('[class*="settings" i], [class*="Settings" i]');
    if (btn) return btn;

    // 3 — SVG gear icon inside a button
    const svgs = container.querySelectorAll('button svg, button svg *');
    for (const el of svgs) {
      const path = el.tagName === 'path' ? el : el.querySelector('path');
      if (path) {
        const d = path.getAttribute('d') || '';
        if (d.includes('M12') || d.includes('M9.5') || d.includes('circle')) {
          const button = el.closest('button');
          if (button) return button;
        }
      }
    }

    // 4 — any button inside a legend-like container
    const legend = container.closest('[class*="legend"], [class*="Legend"]');
    if (legend) {
      const buttons = legend.querySelectorAll('button');
      for (const b of buttons) {
        if (b.querySelector('svg')) return b;
      }
      if (buttons.length > 0) return buttons[buttons.length - 1];
    }

    // 5 — in a floating-pane or widget header
    const pane = container.closest('[class*="pane"], [class*="widget"], [class*="item"]');
    if (pane) {
      const buttons = pane.querySelectorAll('button');
      for (const b of buttons) {
        if (b.offsetWidth < 40 && b.offsetHeight < 40) return b;
      }
    }

    return null;
  }

  // ─── API fallback (injected script) ──────────────────────────

  function tryApiOpenSettings(name) {
    return new Promise((resolve) => {
      const id = 'tvi_' + Date.now();
      const handler = (e) => {
        if (e.data && e.data.type === 'tvi_r' && e.data.id === id) {
          window.removeEventListener('message', handler);
          resolve(e.data.ok);
        }
      };
      window.addEventListener('message', handler);

      const safe = JSON.stringify(name);
      const s = document.createElement('script');
      s.textContent =
        '(' +
        function (n, id) {
          try {
            var w = window.tvWidget;
            if (!w && window.TradingView) {
              w = window.TradingView.widget;
            }
            if (w && w.chart) {
              var ss = w.chart.getAllStudies();
              for (var i = 0; i < ss.length; i++) {
                var study = ss[i];
                if (study.name === n || (study.metadata && study.metadata.name === n)) {
                  w.chart.openStudySettings(study && study.id ? study.id : study);
                  window.postMessage({ type: 'tvi_r', id: id, ok: true }, '*');
                  return;
                }
              }
            }
          } catch (_) {}
          window.postMessage({ type: 'tvi_r', id: id, ok: false }, '*');
        }.toString() +
        ')(' +
        safe +
        ',' +
        JSON.stringify(id) +
        ')';

      document.body.appendChild(s);
      s.remove();

      setTimeout(() => {
        window.removeEventListener('message', handler);
        resolve(false);
      }, 2000);
    });
  }

  // ─── Dialog handling ─────────────────────────────────────────

  async function waitForDialog(timeout) {
    var start = Date.now();
    while (Date.now() - start < timeout) {
      var dlg = findDialogNow();
      if (dlg) return dlg;
      await sleep(300);
    }
    return null;
  }

  function findDialogNow() {
    const dialogs = document.querySelectorAll(
      '[role="dialog"], [class*="dialog"], [class*="Dialog"], [class*="modal"], [class*="overlay"]'
    );

    for (const el of dialogs) {
      if (!isVisible(el)) continue;
      const text = el.textContent;
      if (text.includes('Inputs') || text.includes('Style') || text.includes('Visibility')) {
        return el;
      }
    }

    const all = document.querySelectorAll('div[class]');
    for (const el of all) {
      if (!isVisible(el) || el.children.length < 3) continue;
      if (
        el.offsetHeight > 200 &&
        el.offsetWidth > 300 &&
        (el.textContent.includes('Inputs') || el.textContent.includes('Parameters'))
      ) {
        return el;
      }
    }

    return null;
  }

  function isVisible(el) {
    try {
      const style = window.getComputedStyle(el);
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        el.offsetParent !== null
      );
    } catch (_) {
      return false;
    }
  }

  function clickTab(dialog, name) {
    const tags = ['button', '[role="tab"]', '[class*="tab"]', 'span', 'div'];
    for (const sel of tags) {
      const items = dialog.querySelectorAll(sel);
      for (const el of items) {
        if (el.textContent.trim() === name) {
          el.click();
          return true;
        }
      }
    }
    return false;
  }

  function fillInput(dialog, value) {
    // 1 — by <label>
    const labels = dialog.querySelectorAll('label');
    for (const label of labels) {
      const text = label.textContent.toLowerCase();
      if (!text.includes('value') && !text.includes('data') && !text.includes('csv')) continue;

      const forId = label.getAttribute('for');
      if (forId) {
        const inp = document.getElementById(forId);
        if (inp && matchesInput(inp)) {
          setValue(inp, value);
          return true;
        }
      }

      let sib = label.nextElementSibling;
      while (sib) {
        if (matchesInput(sib)) {
          setValue(sib, value);
          return true;
        }
        sib = sib.nextElementSibling;
      }

      const parent = label.parentElement;
      const inp = parent && parent.querySelector('input, textarea');
      if (inp) {
        setValue(inp, value);
        return true;
      }
    }

    // 2 — first wide text input
    const inputs = dialog.querySelectorAll('input[type="text"], input:not([type]), textarea');
    const sorted = Array.from(inputs)
      .filter((i) => isVisible(i))
      .sort((a, b) => b.offsetWidth - a.offsetWidth);

    if (sorted.length > 0) {
      setValue(sorted[0], value);
      return true;
    }

    return false;
  }

  function matchesInput(el) {
    const tag = el.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea';
  }

  function setValue(el, value) {
    const tag = el.tagName.toLowerCase();
    let proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, 'value');
    if (setter && setter.set) {
      setter.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function clickOk(dialog) {
    const buttons = dialog.querySelectorAll('button');

    for (const btn of buttons) {
      const t = btn.textContent.trim().toLowerCase();
      if (['ok', 'apply', 'done', 'confirm', 'save'].includes(t)) {
        btn.click();
        return true;
      }
    }

    for (const btn of buttons) {
      if (
        btn.classList.contains('primary') ||
        btn.classList.contains('action') ||
        btn.getAttribute('data-role') === 'primary'
      ) {
        btn.click();
        return true;
      }
    }

    const footer = dialog.querySelector('[class*="footer"], [class*="actions"]');
    if (footer) {
      const btns = footer.querySelectorAll('button');
      if (btns.length > 0) {
        btns[btns.length - 1].click();
        return true;
      }
    }

    const visible = Array.from(buttons).filter((b) => isVisible(b));
    if (visible.length > 0) {
      visible[visible.length - 1].click();
      return true;
    }

    return false;
  }

  // ─── Util ────────────────────────────────────────────────────

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
})();
