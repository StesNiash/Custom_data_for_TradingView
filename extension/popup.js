'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const indicatorName = document.getElementById('indicatorName');
  const dataInput = document.getElementById('dataInput');
  const applyBtn = document.getElementById('applyBtn');
  const statusEl = document.getElementById('status');
  const quickFillBtns = document.querySelectorAll('[data-count]');

  chrome.storage.local.get(['indicatorName', 'dataText'], (result) => {
    if (result.indicatorName) indicatorName.value = result.indicatorName;
    if (result.dataText) dataInput.value = result.dataText;
  });

  quickFillBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const count = parseInt(btn.dataset.count, 10);
      dataInput.value = Array.from({ length: count }, (_, i) => i + 1).join(', ');
      saveState();
    });
  });

  applyBtn.addEventListener('click', async () => {
    const name = indicatorName.value.trim() || 'Custom Data Stream';
    const data = dataInput.value.trim();

    if (!data) {
      showStatus('Enter data values', 'error');
      return;
    }

    showStatus('Applying...', 'info');
    applyBtn.disabled = true;

    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];

      if (!tab || !tab.url || !tab.url.includes('tradingview.com')) {
        showStatus('Open a TradingView chart first', 'error');
        return;
      }

      const response = await chrome.tabs.sendMessage(tab.id, {
        type: 'apply-data',
        indicatorName: name,
        data: data
      });

      if (response && response.success) {
        showStatus(response.message || 'Done!', 'success');
      } else {
        showStatus(response?.error || 'Failed to apply', 'error');
      }
    } catch (err) {
      if (err.message.includes('Could not establish connection')) {
        showStatus('Refresh TradingView page and try again', 'error');
      } else {
        showStatus('Error: ' + err.message, 'error');
      }
    } finally {
      applyBtn.disabled = false;
      saveState();
    }
  });

  function showStatus(message, type) {
    statusEl.textContent = message;
    statusEl.className = 'status ' + type;
    statusEl.classList.remove('hidden');
  }

  function saveState() {
    chrome.storage.local.set({
      indicatorName: indicatorName.value.trim(),
      dataText: dataInput.value
    });
  }
});
