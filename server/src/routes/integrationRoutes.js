const express = require('express');
const { body, param, query } = require('express-validator');
const integrationController = require('../controllers/integrationController');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { OAUTH_PROVIDERS } = require('../services/integrationService');

const router = express.Router();
const providerParam = param('provider').isIn(OAUTH_PROVIDERS).withMessage(`provider must be one of ${OAUTH_PROVIDERS.join(', ')}`);

// --- Public: the provider redirects the browser here. Protected by the signed, single-use state.
router.get(
  '/oauth/error',
  [query('code').optional().isString().isLength({ max: 60 }), query('provider').optional().isString().isLength({ max: 30 })],
  validate,
  integrationController.oauthError
);
router.get(
  '/oauth/:provider/callback',
  [
    param('provider').isIn([...OAUTH_PROVIDERS, 'google']),
    query('state').optional().isString().isLength({ max: 2000 }),
    query('code').optional().isString().isLength({ max: 2000 }),
    query('error').optional().isString().isLength({ max: 200 }),
  ],
  validate,
  integrationController.oauthCallback
);

// --- Authenticated
router.use(requireAuth);
router.get('/', integrationController.list);
router.get('/status', integrationController.status);
router.get('/oauth/:provider/start', providerParam, validate, integrationController.startOAuth);
router.post(
  '/',
  [
    body('provider').isIn(OAUTH_PROVIDERS).withMessage(`provider must be one of ${OAUTH_PROVIDERS.join(', ')}`),
    body('enabled').isBoolean().withMessage('enabled must be true or false'),
  ],
  validate,
  integrationController.update
);
router.post('/:provider/test', providerParam, validate, integrationController.test);
router.delete('/:provider', providerParam, validate, integrationController.disconnect);

module.exports = router;
