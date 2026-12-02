import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';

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

function randomSaltBase64() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function isPinConfigured() {
  return Boolean(localStorage.getItem(PIN_HASH_KEY) && localStorage.getItem(PIN_SALT_KEY));
}

function showLockScreen() {
  vaultScreen.classList.add('hidden');
  lockScreen.classList.remove('hidden');
  pinInput.value = '';
  pinMsg.textContent = '';

  if (isPinConfigured()) {
    lockTitle.textContent = 'Masukkan PIN 6-Digit';
    lockDesc.textContent = 'Sahkan PIN untuk membuka peti simpanan.';
    pinSubmitBtn.textContent = 'Buka Kunci';
  } else {
    lockTitle.textContent = 'Tetapkan PIN 6-Digit';
    lockDesc.textContent = 'Cipta 6 digit nombor rahsia untuk kali pertama.';
    pinSubmitBtn.textContent = 'Simpan PIN';
  }
}

function openVault() {
  lockScreen.classList.add('hidden');
  vaultScreen.classList.remove('hidden');
  renderList();
}

pinSubmitBtn.addEventListener('click', async () => {
  const pin = pinInput.value.trim();
  if (!/^\d{6}$/.test(pin)) {
    pinMsg.textContent = 'PIN mesti tepat 6 digit nombor.';
    return;
  }

  if (!isPinConfigured()) {
    const salt = randomSaltBase64();
    const hash = await sha256Hex(`${salt}:${pin}`);
    localStorage.setItem(PIN_SALT_KEY, salt);
    localStorage.setItem(PIN_HASH_KEY, hash);
    openVault();
    return;
  }

  const salt = localStorage.getItem(PIN_SALT_KEY);
  const savedHash = localStorage.getItem(PIN_HASH_KEY);
  const inputHash = await sha256Hex(`${salt}:${pin}`);

  if (inputHash === savedHash) {
    openVault();
  } else {
    pinMsg.textContent = 'PIN salah. Cuba lagi.';
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && !vaultScreen.classList.contains('hidden')) {
    showLockScreen();
  }
});

lockNowBtn.addEventListener('click', showLockScreen);

function getMeta() {
  return JSON.parse(localStorage.getItem(META_KEY) || '[]');
}

function saveMeta(items) {
  localStorage.setItem(META_KEY, JSON.stringify(items));
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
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

  // Sampel bingkai video setiap 1.5 saat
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

importBtn.addEventListener('click', async () => {
  const file = filePicker.files?.[0];
  if (!file) {
    statusMsg.textContent = 'Sila pilih gambar atau video dahulu.';
    return;
  }

  statusMsg.textContent = 'Menyalin ke folder dalaman & mengimbas muka...';
  const isVideo = file.type.startsWith('video/');
  const fileName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const base64Data = await fileToBase64(file);

  if (Capacitor.isNativePlatform()) {
    await Filesystem.writeFile({
      path: `vault/${fileName}`,
      data: base64Data,
      directory: Directory.Data,
      recursive: true
    });
  }

  const faceCount = await scanFileForFaces(file, isVideo);
  const items = getMeta();
  items.unshift({
    id: Date.now().toString(),
    name: file.name,
    storedPath: `vault/${fileName}`,
    type: isVideo ? 'video' : 'image',
    faceCount
  });
  saveMeta(items);

  filePicker.value = '';
  statusMsg.textContent = 'Selesai disimpan ke storan dalaman aplikasi.';
  renderList();
});

function renderList() {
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

  mediaList.innerHTML = items.map((item) => {
    const label = item.faceCount > 0 ? `Ada Muka (${item.faceCount})` : 'Tiada Muka';
    return `
      <div class="item">
        <div><strong>${item.name}</strong> (${item.type})</div>
        <span class="badge">${label}</span>
      </div>
    `;
  }).join('');
}

filterSelect.addEventListener('change', renderList);
showLockScreen();
