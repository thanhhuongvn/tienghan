import './huongiu-ui.css'
import {
  checkAccess,
  renderAccessGate
} from './vocabulary-engine/access.js';

import {
  getExamSession,
  clearExamSession
} from './exam-api.js';

const gate = document.getElementById('hanja-gate');
const content = document.getElementById('hanja-content');
const dataNode = document.getElementById('data');

const endpoint = import.meta.env.DEV
  ? '/exam-backend/functions/v1/topik-hanja'
  : 'https://kddglbxpgeggbisnyiok.supabase.co/functions/v1/topik-hanja';

let generation = 0;

function showMessage(message, retry = true) {
  gate.hidden = false;
  content.hidden = true;
  gate.replaceChildren();

  const p = document.createElement('p');
  p.textContent = message;
  gate.append(p);

  if (retry) {
    const b = document.createElement('button');
    b.textContent = 'Thử lại';
    b.onclick = init;
    gate.append(b);
  }

  const a = document.createElement('a');
  a.href = '/#vocabulary';
  a.textContent = ' ← Thư viện từ vựng';
  gate.append(a);
}

function showLogin(g) {
  renderAccessGate(
    gate,
    true,
    init,
    () => g === generation
  );

  const a = gate.querySelector('a');
  if (a) a.href = '/#vocabulary';
}

async function loadNetwork(token) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    60000
  );

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        action: 'network',
        session_token: token
      }),
      cache: 'no-store',
      credentials: import.meta.env.DEV
        ? 'same-origin'
        : 'omit',
      signal: controller.signal
    });

    const raw = await response.text();
    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      const error = new Error(
        'INVALID_RESPONSE_HTTP_' + response.status
      );
      error.status = response.status;
      throw error;
    }

    if (!response.ok) {
      const error = new Error(
        data.error || 'SERVICE_UNAVAILABLE'
      );
      error.status = response.status;
      throw error;
    }

    if (
      !data.words ||
      !data.roots ||
      Object.keys(data.words).length !== 11564 ||
      Object.keys(data.roots).length !== 2009 ||
      Object.values(data.words).filter(
        w => /^topik-hanja-\d+$/.test(w.id)
      ).length !== 1900
    ) {
      throw new Error('INVALID_HANJA_DATA');
    }

    return data;
  } finally {
    clearTimeout(timeout);
  }
}

async function init() {
  const g = ++generation;

  gate.hidden = false;
  content.hidden = true;
  dataNode.textContent = '{}';

  gate.textContent = 'Đang kiểm tra phiên học…';

  try {
    const allowed = await checkAccess();

    if (g !== generation) return;

    if (!allowed) {
      showLogin(g);
      return;
    }

    const token = getExamSession();

    gate.textContent =
      'Đang tải kho 11.564 từ Hán Hàn…';

    const data = await loadNetwork(token);

    if (g !== generation) return;

    if (getExamSession() !== token) {
      showMessage('Phiên học đã thay đổi.');
      return;
    }

    dataNode.textContent = JSON.stringify(data);

    await import('./hanja-hub.js');

    dataNode.textContent = '{}';

    if (g !== generation) return;

    gate.hidden = true;
    content.hidden = false;

  } catch (error) {
    console.error('[HANJA DEBUG]', {
      name: error.name,
      message: error.message,
      status: error.status,
      stack: error.stack
    });
    if (g !== generation) return;

    dataNode.textContent = '{}';

    if (error.status === 401) {
      clearExamSession();
      showLogin(g);
      return;
    }

    if (error.message === 'HANJA_ACCESS_CLOSED') {
      showMessage(
        'Kho Hán Hàn đang tạm khóa hoặc bảo trì. Vui lòng quay lại sau.'
      );
      return;
    }

    showMessage(
      'Không thể tải kho Hán Hàn. Vui lòng thử lại.'
    );
  }
}

init();
