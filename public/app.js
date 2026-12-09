const byId = id => document.getElementById(id);
const editor = byId('editor');
const settings = byId('settings');
const model = byId('model');
const account = byId('account');
const token = byId('token');
const toggle = byId('toggle-token');
const help = byId('credential-help');
const helpDialog = byId('help-dialog');
const file = byId('file');
const dropzone = byId('dropzone');
const filename = byId('filename');
const before = byId('before');
const after = byId('after');
const download = byId('download');
const submit = byId('submit');
const status = byId('status');

const maxImageBytes = 8 * 1024 * 1024;
const minOutputEdge = 256;
const maxOutputEdge = 1920;
const outputStep = 16;
const extensions = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp'};
const cloudflareCredentials = {
  name: 'Cloudflare',
  guide: 'cloudflare-guide',
  keyLabel: 'API Token',
  hint: 'Workers AI yetkisi gerekir. Token kaydedilmez.',
  keyPattern: /^[A-Za-z0-9_-]{20,180}$/,
  keyMaxLength: 180,
};
const providers = {
  cloudflare: {...cloudflareCredentials, referenceMaxEdge: 512, preferredOutputEdge: 1024},
  // The FLUX.2 Dev reference guide specifies dimensions strictly below 512 px.
  'cloudflare-dev': {...cloudflareCredentials, referenceMaxEdge: 511, preferredOutputEdge: 1536},
  gemini: {
    name: 'Gemini',
    guide: 'gemini-guide',
    keyLabel: 'Gemini API anahtarı',
    badge: 'Ücretli',
    hint: 'Anahtarın bağlı olduğu Google projesinde ücretli faturalandırma açık olmalıdır. İstek ücretleri o projeye yansır.',
    keyPattern: /^[A-Za-z0-9._~+\/=-]{20,512}$/,
    keyMaxLength: 512,
  },
};
let selected = null;
let checking = false;
let processing = false;
let lastResultMessage = '';
let credentialProvider;

function setStatus(message, state = '') {
  status.dataset.state = state;
  status.textContent = message;
}

function showToken(visible) {
  token.type = visible ? 'text' : 'password';
  toggle.textContent = visible ? 'Gizle' : 'Göster';
  toggle.setAttribute('aria-label', providers[model.value].keyLabel + (visible ? ' — gizle' : ' — göster'));
}

function updateProvider() {
  const config = providers[model.value];
  for (const input of [account, token]) {
    if (credentialProvider !== config.name) input.value = '';
    input.removeAttribute('aria-invalid');
  }
  credentialProvider = config.name;
  const usesCloudflare = config.name === 'Cloudflare';
  byId('account-field').hidden = account.disabled = !usesCloudflare;
  account.required = usesCloudflare;
  const badge = byId('model-badge');
  badge.textContent = config.badge ?? '';
  badge.hidden = !config.badge;
  byId('token-label').textContent = config.keyLabel;
  token.placeholder = config.keyLabel;
  token.maxLength = config.keyMaxLength;
  byId('credential-hint').textContent = config.hint;
  const helpLabel = model.selectedOptions[0].textContent + ' için API bilgileri yardımı';
  help.setAttribute('aria-label', helpLabel);
  help.title = helpLabel;
  showToken(false);
  if (!checking) setStatus(lastResultMessage);
}

updateProvider();
model.addEventListener('change', updateProvider);
toggle.addEventListener('click', () => showToken(token.type === 'password'));
help.addEventListener('click', () => {
  byId('help-provider').textContent = model.selectedOptions[0].textContent;
  byId('help-content').replaceChildren(byId(providers[model.value].guide).content.cloneNode(true));
  helpDialog.showModal();
});
byId('help-close').addEventListener('click', () => helpDialog.close());
helpDialog.addEventListener('close', () => help.focus());

for (const input of [account, token]) {
  input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
}

function clearPreview(image, placeholder) {
  if (image.hasAttribute('src')) URL.revokeObjectURL(image.src);
  image.removeAttribute('src');
  image.hidden = true;
  placeholder.hidden = false;
}

function clearResult() {
  clearPreview(after, byId('after-empty'));
  byId('after-size').textContent = '';
  byId('result-provider').hidden = true;
  byId('result-provider').textContent = '';
  lastResultMessage = '';
  download.hidden = true;
  download.removeAttribute('href');
}

function setProcessing(active) {
  processing = active;
  model.disabled = settings.disabled = file.disabled = dropzone.disabled = active;
  submit.setAttribute('aria-disabled', String(active));
  byId('submit-label').textContent = active ? 'İşleniyor…' : 'İyileştir';
  submit.querySelector('.submit-icon').hidden = active;
  submit.querySelector('.spinner').hidden = !active;
  byId('result-preview').setAttribute('aria-busy', String(active));
  byId('result-icon').hidden = active;
  byId('result-spinner').hidden = !active;
  byId('result-caption').textContent = active ? 'Fotoğraf iyileştiriliyor…' : 'Sonuç burada görünecek';
}

async function selectPhoto(picture) {
  if (!picture || processing) return;
  selected = null;
  checking = false;
  const placeholder = byId('before-empty');
  clearPreview(before, placeholder);
  byId('before-size').textContent = '';
  clearResult();
  filename.textContent = picture.name;
  filename.title = picture.name;
  filename.hidden = false;
  byId('upload-label').textContent = 'Fotoğrafı değiştir';

  if (!Object.hasOwn(extensions, picture.type) || picture.size < 12 || picture.size > maxImageBytes) {
    setStatus('En fazla 8 MB boyutunda geçerli bir JPEG, PNG veya WebP seç.', 'error');
    return;
  }

  const url = URL.createObjectURL(picture);
  before.src = url;
  checking = true;
  setStatus('Fotoğraf açılıyor…');

  try {
    await before.decode();
    if (before.src !== url) return;
    selected = picture;
    before.hidden = false;
    placeholder.hidden = true;
    byId('before-size').textContent = formatSize(before.naturalWidth, before.naturalHeight);
    setStatus('Fotoğraf seçildi.');
  } catch {
    if (before.src !== url) return;
    clearPreview(before, placeholder);
    setStatus('Fotoğraf açılamadı. Başka bir dosya seç.', 'error');
  } finally {
    if (before.src === url || !before.hasAttribute('src')) checking = false;
  }
}

dropzone.addEventListener('click', () => file.click());
file.addEventListener('change', () => {
  const picture = file.files[0];
  file.value = '';
  void selectPhoto(picture);
});

function isFileDrag(event) {
  return event.dataTransfer.types.includes('Files');
}

document.addEventListener('dragover', event => {
  if (isFileDrag(event)) event.preventDefault();
});
document.addEventListener('drop', event => {
  if (isFileDrag(event)) event.preventDefault();
});

dropzone.addEventListener('dragover', event => {
  if (processing || !isFileDrag(event)) return;
  event.dataTransfer.dropEffect = 'copy';
  dropzone.classList.add('is-dragging');
});

dropzone.addEventListener('dragleave', event => {
  if (!dropzone.contains(event.relatedTarget)) dropzone.classList.remove('is-dragging');
});

dropzone.addEventListener('drop', event => {
  if (!isFileDrag(event)) return;
  dropzone.classList.remove('is-dragging');
  if (processing) return;
  const pictures = event.dataTransfer.files;
  if (pictures.length > 1) {
    setStatus('Bir seferde yalnızca bir fotoğraf seç.', 'error');
    return;
  }
  void selectPhoto(pictures[0]);
});

function formatSize(width, height) {
  return width + ' × ' + height + ' px';
}

function closestOutputSize(width, height, preferredEdge) {
  const sourceLong = Math.max(width, height);
  const sourceShort = Math.min(width, height);
  let bestLong = minOutputEdge;
  let bestShort = minOutputEdge;
  let bestError = Infinity;

  // Use the model's preferred resolution to break aspect-ratio ties.
  for (let long = minOutputEdge; long <= maxOutputEdge; long += outputStep) {
    for (let short = minOutputEdge; short <= long; short += outputStep) {
      const target = short * sourceLong;
      const candidate = long * sourceShort;
      const error = Math.abs(candidate - target) / Math.max(candidate, target);
      if (error < bestError || (error === bestError && Math.abs(long - preferredEdge) < Math.abs(bestLong - preferredEdge))) {
        bestLong = long;
        bestShort = short;
        bestError = error;
      }
    }
  }
  return width >= height ? [bestLong, bestShort] : [bestShort, bestLong];
}

async function prepareReference(picture, width, height, referenceMaxEdge) {
  const longest = Math.max(width, height);
  if (longest <= referenceMaxEdge) return picture;

  const canvas = document.createElement('canvas');
  const scale = referenceMaxEdge / longest;
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Bu tarayıcı fotoğrafı hazırlayamadı.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(before, 0, 0, canvas.width, canvas.height);
  const body = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!body) throw new Error('Fotoğraf işleme için hazırlanamadı.');
  return body;
}

editor.addEventListener('submit', async event => {
  event.preventDefault();
  if (processing || checking) return;
  const provider = model.value;
  const config = providers[provider];
  const usesCloudflare = config.name === 'Cloudflare';
  const providerLabel = model.selectedOptions[0].textContent;
  const accountId = account.value.trim();
  if (usesCloudflare && !/^[a-f0-9]{32}$/i.test(accountId)) {
    account.setAttribute('aria-invalid', 'true');
    setStatus('32 karakterli Cloudflare hesap kimliğini kontrol et.', 'error');
    account.focus();
    return;
  }
  if (!config.keyPattern.test(token.value.trim())) {
    token.setAttribute('aria-invalid', 'true');
    setStatus(config.name + ' için girdiğin API bilgilerini kontrol et.', 'error');
    token.focus();
    return;
  }
  if (!selected) {
    setStatus('Önce geçerli bir fotoğraf seç.', 'error');
    dropzone.focus();
    return;
  }

  showToken(false);
  clearResult();
  setProcessing(true);
  setStatus(config.name + ' fotoğrafı işliyor…');
  try {
    const {naturalWidth: width, naturalHeight: height} = before;
    const headers = {Authorization: 'Bearer ' + token.value.trim(), 'X-Image-Provider': provider};
    let body = selected;
    let requestedWidth, requestedHeight;
    if (usesCloudflare) {
      [requestedWidth, requestedHeight] = closestOutputSize(width, height, config.preferredOutputEdge);
      body = await prepareReference(selected, width, height, config.referenceMaxEdge);
      headers['X-Cloudflare-Account-ID'] = accountId;
      headers['X-Image-Size'] = requestedWidth + 'x' + requestedHeight;
    }
    headers['Content-Type'] = body.type;
    let response;
    try {
      response = await fetch('/api/enhance', {
        method: 'POST',
        mode: 'same-origin',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        headers,
        body,
      });
    } catch {
      throw new Error('Sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene.');
    }
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.error || 'İşlem tamamlanamadı. Biraz sonra tekrar dene.');
    }
    const blob = await response.blob();
    if (!Object.hasOwn(extensions, blob.type)) throw new Error('Geçerli bir görsel yanıtı alınamadı.');
    const url = URL.createObjectURL(blob);
    after.src = url;
    await after.decode().catch(() => { throw new Error('Sunucudan gelen görsel açılamadı.'); });
    const {naturalWidth: actualWidth, naturalHeight: actualHeight} = after;
    const actualSize = formatSize(actualWidth, actualHeight);
    byId('after-size').textContent = actualSize;
    after.hidden = false;
    byId('after-empty').hidden = true;
    download.href = url;
    download.download = 'iyilestirilmis.' + extensions[blob.type];
    download.hidden = false;
    const resultProvider = byId('result-provider');
    resultProvider.textContent = 'Sonuç modeli · ' + providerLabel;
    resultProvider.hidden = false;
    lastResultMessage = 'İyileştirilmiş fotoğraf hazır.';
    if (usesCloudflare && (actualWidth !== requestedWidth || actualHeight !== requestedHeight)) {
      const requestedSize = formatSize(requestedWidth, requestedHeight);
      lastResultMessage = 'Cloudflare ' + requestedSize + ' yerine ' + actualSize + ' döndürdü. Fotoğraf hazır.';
    }
    setStatus(lastResultMessage);
  } catch (error) {
    clearResult();
    setStatus(error.message || 'İşlem tamamlanamadı. Tekrar dene.', 'error');
  } finally {
    setProcessing(false);
  }
});
