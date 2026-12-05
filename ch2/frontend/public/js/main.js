import KeycloakRuntime from '/keycloak-js/keycloak.js';

/** @type {typeof import('keycloak-js').default} */
const Keycloak = KeycloakRuntime;

function output(content, title = 'Output') {
  const formatted =
    typeof content === 'object' ? JSON.stringify(content, null, 2) : content;
  document.getElementById('output-title').textContent = title;
  document.getElementById('output').textContent = formatted;
}

function showProfile(kc) {
  const displayName =
    kc.idTokenParsed.name || kc.idTokenParsed.preferred_username || 'User';
  const username = kc.idTokenParsed.email || kc.idTokenParsed.preferred_username || '';

  document.getElementById('name').textContent = `Hello, ${displayName}`;
  document.getElementById('username').textContent = username;

  const pictureEl = document.getElementById('picture');
  const fallbackEl = document.getElementById('avatar-fallback');

  if (kc.idTokenParsed.picture) {
    pictureEl.src = kc.idTokenParsed.picture;
    pictureEl.classList.remove('hidden');
    fallbackEl.classList.add('hidden');
  } else {
    fallbackEl.textContent = displayName.charAt(0).toUpperCase();
    fallbackEl.classList.remove('hidden');
    pictureEl.classList.add('hidden');
  }

  document.getElementById('user').classList.remove('hidden');
}

async function sendRequest(kc, serviceUrl) {
  output('Calling service...', 'Service Response');
  try {
    const response = await fetch(serviceUrl, {
      headers: {
        Authorization: `Bearer ${kc.token}`,
      },
    });
    const text = await response.text();
    output(`HTTP ${response.status}\n\n${text}`, 'Service Response');
  } catch (err) {
    output(`Request failed: ${err.message}`, 'Service Response');
  }
}

function logAuthCallbackParams() {
  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  const queryParams = new URLSearchParams(window.location.search);
  const code = hashParams.get('code') || queryParams.get('code');
  const state = hashParams.get('state') || queryParams.get('state');

  if (!code) {
    return;
  }

  let pkceCodeVerifier = null;
  if (state) {
    const rawState = localStorage.getItem(`kc-callback-${state}`);
    if (rawState) {
      try {
        pkceCodeVerifier = JSON.parse(rawState).pkceCodeVerifier ?? null;
      } catch {
        pkceCodeVerifier = null;
      }
    }
  }

  console.log('[Keycloak OAuth Callback]', {
    authorizationCode: code,
    pkceCodeVerifier,
  });
}

async function initApp() {
  const configResponse = await fetch('/config');
  const { kcUrl, kcClientId, serviceUrl } = await configResponse.json();

  const kc = new Keycloak({
    url: kcUrl,
    realm: 'myrealm',
    clientId: kcClientId,
  });

  document.getElementById('btn-login').addEventListener('click', () => kc.login());
  document.getElementById('btn-logout').addEventListener('click', () => kc.logout());
  document
    .getElementById('btn-id-token')
    .addEventListener('click', () => output(kc.idTokenParsed, 'ID Token'));
  document
    .getElementById('btn-access-token')
    .addEventListener('click', () => output(kc.tokenParsed, 'Access Token'));
  document.getElementById('btn-refresh').addEventListener('click', async () => {
    await kc.updateToken(-1);
    output(kc.idTokenParsed, 'Refreshed ID Token');
    showProfile(kc);
  });
  document
    .getElementById('btn-invoke')
    .addEventListener('click', () => sendRequest(kc, serviceUrl));

  logAuthCallbackParams();
  await kc.init({ messageReceiveTimeout: 100000 });

  if (kc.authenticated) {
    showProfile(kc);
  } else {
    document.getElementById('anonymous').classList.remove('hidden');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  initApp().catch((err) => {
    console.error('Failed to initialize Keycloak:', err);
  });
});