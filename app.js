const PIN_HASH_KEY = 'kv_pin_hash';
const PIN_SALT_KEY = 'kv_pin_salt';
const META_KEY = 'kv_media_meta';

const lockScreen = document.getElementById('lockScreen');
const vaultScreen = document.getElementById('vaultScreen');
const lockTitle = document.getElementById('lockTitle');
const lockDesc = document.getElementById('lockDesc');
const pinInput = document.getElementById('pinInput');
const pinSubmitBtn = document.getElementById('pinSubmitBtn');
const pinMsg = document.getElementById('pinMsg');
const filePicker = document.getElementById('filePicker');
const importBtn = document.getElementById('importBtn');
const statusMsg = document.getElementById('statusMsg');
const mediaList = document.getElementById('mediaList');
const filterSelect = document.getElementById('filterSelect');
const lockNowBtn = document.getElementById('lockNowBtn');
const viewerModal = document.getElementById('viewerModal');
const viewerTitle = document.getElementById('viewerTitle');
const viewerBody = document.getElementById('viewerBody');
const closeViewerBtn = document.getElementById('closeViewerBtn');

const memoryStore = new Map();

function safeGetItem(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (_) {
    return memoryStore.get(key) ?? null;
  }
}

function safeSetItem(key, value) {
  memoryStore.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch (_) {
    // Guna memoryStore jika localStorage tidak tersedia
  }
}

function randomSaltBase64() {
  const bytes = new Uint8Array(16);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return btoa(String.fromCharCode(...bytes));
}

function fallbackHashHex(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
}

async function sha256Hex(text) {
  try {
    if (window.crypto && window.crypto.subtle && typeof TextEncoder !== 'undefined') {
      const data = new TextEncoder().encode(text);
      const digest = await window.crypto.subtle.digest('SHA-256', data);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (_) {
    // Guna fallback jika crypto.subtle tidak disokong
  }
  return fallbackHashHex(text);
}

function isPinConfigured() {
  return Boolean(safeGetItem(PIN_HASH_KEY) && safeGetItem(PIN_SALT_KEY));
}

function closeViewer() {
  if (viewerBody) viewerBody.innerHTML = '';
  if (viewerModal) viewerModal.classList.add('hidden');
}

function showLockScreen() {
  closeViewer();
  if (vaultScreen) vaultScreen.classList.add('hidden');
  if (lockScreen) lockScreen.classList.remove('hidden');
  if (pinInput) pinInput.value = '';
  if (pinMsg) pinMsg.textContent = '';

  if (isPinConfigured()) {
    if (lockTitle) lockTitle.textContent = 'Masukkan PIN 6-Digit';
    if (lockDesc) lockDesc.textContent = 'Sahkan PIN untuk membuka peti simpanan.';
    if (pinSubmitBtn) pinSubmitBtn.textContent = 'Buka Kunci';
  } else {
    if (lockTitle) lockTitle.textContent = 'Tetapkan PIN 6-Digit';
    if (lockDesc) lockDesc.textContent = 'Cipta 6 digit nombor rahsia untuk kali pertama.';
    if (pinSubmitBtn) pinSubmitBtn.textContent = 'Simpan PIN';
  }
}

function openVault() {
  if (lockScreen) lockScreen.classList.add('hidden');
  if (vaultScreen) vaultScreen.classList.remove('hidden');
  renderList();
}

pinInput?.addEventListener('input', () => {
  pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 6);
});

async function handlePinSubmit() {
  if (!pinSubmitBtn || !pinInput) return;
  pinSubmitBtn.disabled = true;
  if (pinMsg) pinMsg.textContent = '';

  try {
    const pin = pinInput.value.replace(/\D/g, '');
    if (!/^\d{6}$/.test(pin)) {
      if (pinMsg) pinMsg.textContent = 'PIN mesti tepat 6 digit nombor.';
      return;
    }

    if (!isPinConfigured()) {
      const salt = randomSaltBase64();
      const hash = await sha256Hex(`${salt}:${pin}`);
      safeSetItem(PIN_SALT_KEY, salt);
      safeSetItem(PIN_HASH_KEY, hash);
      openVault();
      return;
    }

    const salt = safeGetItem(PIN_SALT_KEY);
    const savedHash = safeGetItem(PIN_HASH_KEY);
    const inputHash = await sha256Hex(`${salt}:${pin}`);

    if (inputHash === savedHash) {
      openVault();
    } else if (pinMsg) {
      pinMsg.textContent = 'PIN salah. Cuba lagi.';
    }
  } catch (err) {
    if (pinMsg) pinMsg.textContent = `Ralat: ${err?.message || 'gagal memproses PIN'}`;
  } finally {
    pinSubmitBtn.disabled = false;
  }
}

pinSubmitBtn?.addEventListener('click', handlePinSubmit);
pinInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    handlePinSubmit();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && vaultScreen && !vaultScreen.classList.contains('hidden')) {
    showLockScreen();
  }
});

lockNowBtn?.addEventListener('click', showLockScreen);
closeViewerBtn?.addEventListener('click', closeViewer);

function getMeta() {
  try {
    return JSON.parse(safeGetItem(META_KEY) || '[]');
  } catch (_) {
    return [];
  }
}

function saveMeta(items) {
  try {
    safeSetItem(META_KEY, JSON.stringify(items));
  } catch (_) {
    if (statusMsg) statusMsg.textContent = 'Storan penuh untuk fail bersaiz besar.';
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function detectFacesOnImage(imgElement) {
  if ('FaceDetector' in window) {
    try {
      const detector = new window.FaceDetector({ fastMode: true });
      const faces = await detector.detect(imgElement);
      return faces.length;
    } catch (_) {
      return 0;
    }
  }
  return 0;
}

async function scanFileForFaces(file, isVideo) {
  if (!isVideo) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    const count = await detectFacesOnImage(img);
    URL.revokeObjectURL(url);
    return count;
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.muted = true;
  await new Promise((res) => { video.onloadedmetadata = res; });

  const canvas = document.createElement('canvas');
  canvas.width = Math.min(video.videoWidth || 320, 480);
  canvas.height = Math.min(video.videoHeight || 240, 360);
  const ctx = canvas.getContext('2d');

  let maxFaces = 0;
  const stepSec = 1.5;
  const duration = Math.min(video.duration || 0, 30);

  for (let t = 0; t <= duration; t += stepSec) {
    video.currentTime = t;
    await new Promise((res) => { video.onseeked = res; });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = new Image();
    img.src = canvas.toDataURL('image/jpeg', 0.7);
    await img.decode();
    const count = await detectFacesOnImage(img);
    if (count > maxFaces) maxFaces = count;
  }

  URL.revokeObjectURL(url);
  return maxFaces;
}

function openMediaItem(item) {
  if (!viewerModal || !viewerTitle || !viewerBody) return;
  viewerTitle.innerHTML = `<strong>${item.name}</strong>`;
  viewerBody.innerHTML = '';

  if (item.type === 'video') {
    const vid = document.createElement('video');
    vid.src = item.dataUrl;
    vid.controls = true;
    vid.autoplay = true;
    vid.style.width = '100%';
    vid.style.borderRadius = '8px';
    viewerBody.appendChild(vid);
  } else {
    const img = document.createElement('img');
    img.src = item.dataUrl;
    img.alt = item.name;
    img.style.width = '100%';
    img.style.borderRadius = '8px';
    viewerBody.appendChild(img);
  }

  viewerModal.classList.remove('hidden');
}

importBtn?.addEventListener('click', async () => {
  const file = filePicker?.files?.[0];
  if (!file) {
    if (statusMsg) statusMsg.textContent = 'Sila pilih gambar atau video dahulu.';
    return;
  }

  if (statusMsg) statusMsg.textContent = 'Menyimpan & mengimbas muka...';
  const isVideo = file.type.startsWith('video/');
  const dataUrl = await fileToDataUrl(file);
  const faceCount = await scanFileForFaces(file, isVideo);

  const items = getMeta();
  items.unshift({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    dataUrl,
    type: isVideo ? 'video' : 'image',
    faceCount
  });
  saveMeta(items);

  if (filePicker) filePicker.value = '';
  if (statusMsg) statusMsg.textContent = 'Selesai disimpan. Ketuk item untuk lihat.';
  renderList();
});

function renderList() {
  if (!mediaList || !filterSelect) return;
  const filter = filterSelect.value;
  const items = getMeta().filter((item) => {
    if (filter === 'has_face') return item.faceCount > 0;
    if (filter === 'no_face') return item.faceCount === 0;
    return true;
  });

  if (items.length === 0) {
    mediaList.innerHTML = '<p>Tiada fail untuk dipaparkan.</p>';
    return;
  }

  mediaList.innerHTML = '';
  items.forEach((item) => {
    const label = item.faceCount > 0 ? `Ada Muka (${item.faceCount})` : 'Tiada Muka';
    const div = document.createElement('div');
    div.className = 'item';
    div.style.cursor = 'pointer';
    div.innerHTML = `
      <div><strong>${item.name}</strong> (${item.type})</div>
      <span class="badge">${label} · Ketuk untuk buka</span>
    `;
    div.addEventListener('click', () => openMediaItem(item));
    mediaList.appendChild(div);
  });
}

filterSelect?.addEventListener('change', renderList);
showLockScreen();
