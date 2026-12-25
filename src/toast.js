let region, timer;

export function dismissToast() {
  clearTimeout(timer);
  region?.remove();
  region = null;
}

export function showToast(message, { duration = 4200, retry = false } = {}) {
  dismissToast();
  region = document.createElement('div');
  region.id = 'app-toast';
  region.className = 'toast-region';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  region.setAttribute('aria-atomic', 'true');
  const content = document.createElement('div'); content.className = 'toast';
  const text = document.createElement('span'); text.textContent = message; content.append(text);
  if (retry) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'text-button'; button.dataset.command = 'retry'; button.textContent = '재시도';
    content.append(button);
  }
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'text-button'; close.textContent = '✕'; close.setAttribute('aria-label', '알림 닫기');
  close.addEventListener('click', dismissToast); content.append(close); region.append(content);
  // A modal's top layer also needs to own its toast; z-index alone cannot cross it.
  (document.querySelector('dialog[open]') || document.body).append(region);
  timer = setTimeout(() => {
    if (region?.contains(document.activeElement)) region.addEventListener('focusout', dismissToast, { once: true });
    else dismissToast();
  }, duration);
}
