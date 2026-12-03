import api from './api';

export const integrationApi = {
  /** -> { integrations: [...], encryptionConfigured, ai: { openrouter, gemini } } */
  list: () => api.get('/integrations').then((r) => r.data.data),
  status: () => api.get('/integrations/status').then((r) => r.data.data),
  /** -> { url } to navigate to for the provider's consent screen */
  startOAuth: (provider) => api.get(`/integrations/oauth/${provider}/start`).then((r) => r.data.data),
  setEnabled: (provider, enabled) => api.post('/integrations', { provider, enabled }).then((r) => r.data.data),
  test: (provider) => api.post(`/integrations/${provider}/test`).then((r) => r.data.data),
  disconnect: (provider) => api.delete(`/integrations/${provider}`).then((r) => r.data.data),
};

/** Messages for the ?error= codes the OAuth callback redirects with. */
export const OAUTH_ERROR_MESSAGES = {
  OAUTH_STATE_INVALID: 'The sign-in link expired or was tampered with. Please connect again.',
  OAUTH_STATE_REUSED: 'That sign-in link was already used. Please connect again.',
  OAUTH_PROVIDER_MISMATCH: 'The callback did not match the provider being connected.',
  ACCESS_DENIED: 'Access was not granted. Connect again and approve the requested permissions.',
  PERMISSION_DENIED: 'Some required permissions were not granted. Connect again and allow all of them.',
  OAUTH_EXCHANGE_FAILED: 'The provider rejected the sign-in. Please try again.',
};
