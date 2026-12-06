'use strict';

const STEPS = ['discovery', 'authentication', 'token', 'refresh', 'userinfo'];
const STORAGE_KEY = 'oidc_playground_state';

let state = loadState();
let defaultKcUrl = 'http://localhost:8080';

/*************************/
/* Utility & Crypto      */
/*************************/

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                return { step: 'discovery', ...parsed };
            }
        }
    } catch {
        // Ignore corrupted localStorage state
    }
    return { step: 'discovery' };
}

function setState(key, value) {
    state[key] = value;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Ignore storage quota errors
    }
    renderSessionBadges();
}

function getInput(id) {
    return document.getElementById(id).value.trim();
}

function setInput(id, value) {
    const el = document.getElementById(id);
    if (el) {
        el.value = value ?? '';
    }
}

function setOutput(id, value) {
    const el = document.getElementById(id);
    if (!el) return;

    if (value === null || value === undefined || value === '') {
        el.textContent = '';
        return;
    }

    if (typeof value === 'object') {
        el.textContent = JSON.stringify(value, null, 2);
        return;
    }

    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try {
                el.textContent = JSON.stringify(JSON.parse(trimmed), null, 2);
                return;
            } catch {
                // Fall back to raw text
            }
        }
        el.textContent = value;
    }
}

function showAlert(message, type = 'error') {
    const el = document.getElementById('global-alert');
    el.textContent = message;
    el.className = `alert alert-${type}`;
}

function clearAlert() {
    const el = document.getElementById('global-alert');
    el.textContent = '';
    el.className = 'alert hidden';
}

function base64UrlEncode(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

function base64UrlDecode(input) {
    let base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4;
    if (pad === 1) {
        throw new Error('Invalid base64url string length');
    }
    if (pad > 1) {
        base64 += '='.repeat(4 - pad);
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
}

function decodeJwt(token) {
    const parts = token.split('.');
    if (parts.length !== 3) {
        throw new Error('Invalid JWT format');
    }
    return {
        header: JSON.parse(base64UrlDecode(parts[0])),
        payload: JSON.parse(base64UrlDecode(parts[1])),
        signature: parts[2]
    };
}

function randomBase64Url(byteLength = 32) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return base64UrlEncode(bytes);
}

async function generatePkceChallenge(verifier) {
    if (!window.crypto || !window.crypto.subtle) {
        throw new Error('Web Crypto API is unavailable in this context (requires HTTPS or localhost)');
    }
    const data = new TextEncoder().encode(verifier);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return base64UrlEncode(new Uint8Array(digest));
}

function getRedirectUri() {
    return `${window.location.origin}${window.location.pathname}`;
}

function renderSessionBadges() {
    const container = document.getElementById('session-badges');
    container.textContent = '';

    const items = [];
    if (state.discovery) items.push({ label: 'Discovery', ok: true });
    if (state.accessToken) items.push({ label: 'Access Token', ok: true });
    if (state.refreshToken) items.push({ label: 'Refresh Token', ok: true });

    for (const item of items) {
        const span = document.createElement('span');
        span.className = item.ok ? 'badge badge-success' : 'badge';
        span.textContent = item.label;
        container.appendChild(span);
    }
}

function renderIdTokenMeta(payload) {
    const meta = document.getElementById('idtoken-meta');
    if (!payload || typeof payload.exp !== 'number') {
        meta.classList.add('hidden');
        return;
    }
    const expDate = new Date(payload.exp * 1000);
    const isExpired = Date.now() > expDate.getTime();
    meta.textContent = `${isExpired ? 'Expired' : 'Expires'}: ${expDate.toLocaleString()}`;
    meta.classList.remove('hidden');
}

function displayIdToken(token) {
    if (!token) {
        setOutput('output-idtokenHeader', '-');
        setOutput('output-idtoken', '-');
        setOutput('output-idtokenSignature', '-');
        document.getElementById('idtoken-meta').classList.add('hidden');
        return;
    }

    try {
        const decoded = decodeJwt(token);
        setOutput('output-idtokenHeader', decoded.header);
        setOutput('output-idtoken', decoded.payload);
        setOutput('output-idtokenSignature', decoded.signature);
        renderIdTokenMeta(decoded.payload);
    } catch (err) {
        setOutput('output-idtokenHeader', `Failed to decode JWT: ${err.message}`);
        setOutput('output-idtoken', '-');
        setOutput('output-idtokenSignature', '-');
    }
}

async function fetchJson(url, options = {}) {
    const response = await fetch(url, options);
    const rawText = await response.text();

    let data = null;
    if (rawText) {
        try {
            data = JSON.parse(rawText);
        } catch {
            data = rawText;
        }
    }

    if (!response.ok) {
        const errorDetail = typeof data === 'object' && data !== null
            ? (data.error_description || data.error || JSON.stringify(data))
            : (data || response.statusText);
        const error = new Error(`HTTP ${response.status}: ${errorDetail}`);
        error.status = response.status;
        error.rawText = rawText;
        error.data = data;
        throw error;
    }

    return { data, rawText };
}

/****************************/
/* OpenID Connect functions */
/****************************/

async function loadDiscovery() {
    clearAlert();
    const issuer = getInput('input-issuer').replace(/\/+$/, '');
    if (!issuer) {
        showAlert('Please enter an Issuer URL.', 'warning');
        return;
    }

    setState('issuer', issuer);
    const btn = document.getElementById('btn-load-discovery');
    btn.disabled = true;

    try {
        const { data } = await fetchJson(`${issuer}/.well-known/openid-configuration`);
        setState('discovery', data);
        setOutput('output-discovery', data);
        showAlert('OpenID Provider Configuration loaded successfully.', 'success');
    } catch (err) {
        setOutput('output-discovery', err.rawText || err.message);
        showAlert(`Failed to load discovery configuration: ${err.message}`, 'error');
    } finally {
        btn.disabled = false;
    }
}

async function generateAuthenticationRequest() {
    clearAlert();
    if (!state.discovery || !state.discovery.authorization_endpoint) {
        showAlert('Please load the OpenID Provider Configuration in Step 1 first.', 'warning');
        return;
    }

    const clientId = getInput('input-clientid');
    if (!clientId) {
        showAlert('client_id is required.', 'warning');
        return;
    }

    const scope = getInput('input-scope');
    const prompt = getInput('input-prompt');
    const maxAge = getInput('input-maxage');
    const loginHint = getInput('input-loginhint');
    const oauthState = getInput('input-state') || randomBase64Url(16);
    const nonce = getInput('input-nonce') || randomBase64Url(16);
    const usePkce = document.getElementById('input-pkce').checked;

    setInput('input-state', oauthState);
    setInput('input-nonce', nonce);

    let codeVerifier = null;
    let codeChallenge = null;

    if (usePkce) {
        try {
            codeVerifier = randomBase64Url(32);
            codeChallenge = await generatePkceChallenge(codeVerifier);
        } catch (err) {
            showAlert(`PKCE generation failed: ${err.message}`, 'error');
            return;
        }
    }

    setState('authenticationInput', {
        clientId,
        scope,
        prompt,
        maxAge,
        loginHint,
        usePkce
    });
    setState('expectedState', oauthState);
    setState('codeVerifier', codeVerifier);

    const url = new URL(state.discovery.authorization_endpoint);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', getRedirectUri());
    url.searchParams.set('state', oauthState);
    url.searchParams.set('nonce', nonce);

    if (scope) url.searchParams.set('scope', scope);
    if (prompt) url.searchParams.set('prompt', prompt);
    if (maxAge) url.searchParams.set('max_age', maxAge);
    if (loginHint) url.searchParams.set('login_hint', loginHint);
    if (usePkce && codeChallenge) {
        url.searchParams.set('code_challenge', codeChallenge);
        url.searchParams.set('code_challenge_method', 'S256');
    }

    const formattedParams = Array.from(url.searchParams.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('\n');
    setOutput('output-authenticationRequest', `${url.origin}${url.pathname}\n\n${formattedParams}`);

    const sendBtn = document.getElementById('authenticationRequestLink');
    sendBtn.classList.remove('hidden');
    sendBtn.onclick = () => {
        window.location.assign(url.toString());
    };
}

async function loadTokens() {
    clearAlert();
    if (!state.discovery || !state.discovery.token_endpoint) {
        showAlert('Please load the OpenID Provider Configuration in Step 1 first.', 'warning');
        return;
    }

    const code = getInput('input-code');
    const clientId = getInput('input-clientid');
    if (!code) {
        showAlert('Authorization Code is required.', 'warning');
        return;
    }
    if (!clientId) {
        showAlert('client_id is required (set in Step 2).', 'warning');
        return;
    }

    const params = new URLSearchParams();
    params.set('grant_type', 'authorization_code');
    params.set('code', code);
    params.set('client_id', clientId);
    params.set('redirect_uri', getRedirectUri());
    if (state.codeVerifier) {
        params.set('code_verifier', state.codeVerifier);
    }

    const formattedBody = Array.from(params.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('\n');
    setOutput('output-tokenRequest', `POST ${state.discovery.token_endpoint}\n\n${formattedBody}`);

    const btn = document.getElementById('btn-load-tokens');
    btn.disabled = true;

    try {
        const { data, rawText } = await fetchJson(state.discovery.token_endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString()
        });

        setOutput('output-response', rawText);
        if (data.refresh_token) setState('refreshToken', data.refresh_token);
        if (data.id_token) setState('idToken', data.id_token);
        if (data.access_token) setState('accessToken', data.access_token);
        setState('codeVerifier', null);

        displayIdToken(data.id_token);
        showAlert('Tokens retrieved successfully.', 'success');
    } catch (err) {
        setOutput('output-response', err.rawText || err.message);
        displayIdToken(null);
        showAlert(`Token exchange failed: ${err.message}`, 'error');
    } finally {
        btn.disabled = false;
    }
}

async function refreshTokens() {
    clearAlert();
    if (!state.discovery || !state.discovery.token_endpoint) {
        showAlert('Please load the OpenID Provider Configuration in Step 1 first.', 'warning');
        return;
    }
    if (!state.refreshToken) {
        showAlert('No refresh_token available. Complete Step 3 (Token Exchange) first.', 'warning');
        return;
    }

    const clientId = getInput('input-clientid');
    const scope = getInput('input-scope');

    const params = new URLSearchParams();
    params.set('grant_type', 'refresh_token');
    params.set('refresh_token', state.refreshToken);
    if (clientId) params.set('client_id', clientId);
    if (scope) params.set('scope', scope);

    const formattedBody = Array.from(params.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('\n');
    setOutput('output-refreshRequest', `POST ${state.discovery.token_endpoint}\n\n${formattedBody}`);

    const btn = document.getElementById('btn-refresh-tokens');
    btn.disabled = true;

    try {
        const { data, rawText } = await fetchJson(state.discovery.token_endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString()
        });

        setOutput('output-refreshResponse', rawText);
        if (data.refresh_token) setState('refreshToken', data.refresh_token);
        if (data.id_token) setState('idToken', data.id_token);
        if (data.access_token) setState('accessToken', data.access_token);

        if (data.id_token) {
            try {
                const decoded = decodeJwt(data.id_token);
                setOutput('output-idtokenRefreshed', decoded.payload);
            } catch (decodeErr) {
                setOutput('output-idtokenRefreshed', `Failed to decode JWT: ${decodeErr.message}`);
            }
        } else {
            setOutput('output-idtokenRefreshed', 'No id_token in refresh response.');
        }

        showAlert('Tokens refreshed successfully.', 'success');
    } catch (err) {
        setOutput('output-refreshResponse', err.rawText || err.message);
        setOutput('output-idtokenRefreshed', '-');
        showAlert(`Token refresh failed: ${err.message}`, 'error');
    } finally {
        btn.disabled = false;
    }
}

async function userInfo() {
    clearAlert();
    if (!state.discovery || !state.discovery.userinfo_endpoint) {
        showAlert('Please load the OpenID Provider Configuration in Step 1 first.', 'warning');
        return;
    }
    if (!state.accessToken) {
        showAlert('No access_token available. Complete Step 3 (Token Exchange) first.', 'warning');
        return;
    }

    setOutput(
        'output-userInfoRequest',
        `GET ${state.discovery.userinfo_endpoint}\n\nAuthorization: Bearer ${state.accessToken}`
    );

    const btn = document.getElementById('btn-userinfo');
    btn.disabled = true;

    try {
        const { rawText } = await fetchJson(state.discovery.userinfo_endpoint, {
            method: 'GET',
            headers: { Authorization: `Bearer ${state.accessToken}` }
        });
        setOutput('output-userInfoResponse', rawText);
        showAlert('UserInfo retrieved successfully.', 'success');
    } catch (err) {
        setOutput('output-userInfoResponse', err.rawText || err.message);
        showAlert(`UserInfo request failed: ${err.message}`, 'error');
    } finally {
        btn.disabled = false;
    }
}

/*************************/
/* Application functions */
/*************************/

function reset() {
    localStorage.removeItem(STORAGE_KEY);
    window.location.replace(window.location.pathname);
}

function goToStep(targetStep) {
    if (!STEPS.includes(targetStep)) {
        targetStep = 'discovery';
    }
    clearAlert();
    setState('step', targetStep);

    for (const s of STEPS) {
        const panel = document.getElementById(`step-${s}`);
        if (panel) {
            panel.classList.toggle('hidden', s !== targetStep);
        }
    }

    const tabs = document.querySelectorAll('.step-tab');
    for (const tab of tabs) {
        const isActive = tab.dataset.step === targetStep;
        tab.classList.toggle('active', isActive);
        tab.setAttribute('aria-selected', String(isActive));
    }

    if (targetStep === 'discovery') {
        setInput('input-issuer', state.issuer || `${defaultKcUrl}/realms/myrealm`);
    } else if (targetStep === 'authentication' && state.authenticationInput) {
        const auth = state.authenticationInput;
        setInput('input-clientid', auth.clientId);
        setInput('input-scope', auth.scope);
        setInput('input-prompt', auth.prompt);
        setInput('input-maxage', auth.maxAge);
        setInput('input-loginhint', auth.loginHint);
        if (typeof auth.usePkce === 'boolean') {
            document.getElementById('input-pkce').checked = auth.usePkce;
        }
    }
}

async function copyOutput(targetId, buttonEl) {
    const el = document.getElementById(targetId);
    if (!el || !navigator.clipboard) return;
    try {
        await navigator.clipboard.writeText(el.textContent);
        const original = buttonEl.textContent;
        buttonEl.textContent = 'Copied!';
        setTimeout(() => {
            buttonEl.textContent = original;
        }, 1200);
    } catch {
        showAlert('Clipboard write failed.', 'warning');
    }
}

function handleAuthCallback() {
    const searchParams = new URLSearchParams(window.location.search);
    const code = searchParams.get('code');
    const returnedState = searchParams.get('state');
    const error = searchParams.get('error');
    const errorDescription = searchParams.get('error_description');

    if (!code && !error) return;

    if (code) {
        setInput('input-code', code);
        let msg = `code=${code}`;
        if (returnedState) {
            const stateMatch = state.expectedState && returnedState === state.expectedState;
            msg += `\nstate=${returnedState} (${stateMatch ? 'verified' : 'mismatch!'})`;
            if (state.expectedState && !stateMatch) {
                showAlert('Warning: Returned OAuth state does not match expected state!', 'warning');
            } else {
                showAlert('Authorization code received! You can now exchange it in Step 3.', 'success');
            }
        }
        setOutput('output-authenticationResponse', msg);
        document.getElementById('btn-goto-token').classList.remove('hidden');
    } else if (error) {
        const msg = `error=${error}${errorDescription ? `\nerror_description=${errorDescription}` : ''}`;
        setOutput('output-authenticationResponse', msg);
        showAlert(`Authorization error: ${error}${errorDescription ? ` (${errorDescription})` : ''}`, 'error');
    }

    window.history.replaceState({}, document.title, window.location.pathname);
}

function bindEvents() {
    document.querySelectorAll('.step-tab').forEach((tab) => {
        tab.addEventListener('click', () => goToStep(tab.dataset.step));
    });

    document.getElementById('btn-reset').addEventListener('click', reset);
    document.getElementById('btn-load-discovery').addEventListener('click', loadDiscovery);
    document.getElementById('btn-generate-auth').addEventListener('click', generateAuthenticationRequest);
    document.getElementById('btn-goto-token').addEventListener('click', () => goToStep('token'));
    document.getElementById('btn-load-tokens').addEventListener('click', loadTokens);
    document.getElementById('btn-refresh-tokens').addEventListener('click', refreshTokens);
    document.getElementById('btn-userinfo').addEventListener('click', userInfo);

    document.querySelectorAll('.copy-btn').forEach((btn) => {
        btn.addEventListener('click', () => copyOutput(btn.dataset.copy, btn));
    });
}

async function init() {
    bindEvents();

    try {
        const res = await fetch('/api/config');
        if (res.ok) {
            const cfg = await res.json();
            if (cfg.kcUrl) {
                defaultKcUrl = cfg.kcUrl.replace(/\/+$/, '');
            }
        }
    } catch {
        // Keep fallback defaultKcUrl
    }

    goToStep(state.step);
    renderSessionBadges();

    if (state.discovery) {
        setOutput('output-discovery', state.discovery);
    }
    if (state.idToken) {
        displayIdToken(state.idToken);
    }

    handleAuthCallback();
}

document.addEventListener('DOMContentLoaded', init);
