const express = require('express');
const { body, param, query } = require('express-validator');
const workflowController = require('../controllers/workflowController');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { generateLimiter, runLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
const STATUSES = ['draft', 'active', 'paused', 'archived'];

router.use(requireAuth);

const idParam = param('id').isMongoId().withMessage('Invalid workflow id');

const workflowBody = (isCreate) => [
  body('name')
    .optional()
    .isString().withMessage('Name must be text')
    .trim()
    .isLength({ max: 120 }).withMessage('Name must be at most 120 characters'),
  body('description').optional().isString().isLength({ max: 2000 }).withMessage('Description must be at most 2000 characters'),
  body('status').optional().isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  body('tags').optional().isArray({ max: 20 }).withMessage('Tags must be a list of at most 20 items'),
  body('tags.*').optional().isString().isLength({ max: 30 }).withMessage('Each tag must be at most 30 characters'),
  body('nodes').optional().isArray({ max: 200 }).withMessage('Nodes must be a list of at most 200 items'),
  body('nodes.*.id').optional().isString().notEmpty().withMessage('Every node needs an id'),
  body('nodes.*.data.nodeType').optional().isString().withMessage('Every node needs a nodeType'),
  body('edges').optional().isArray({ max: 500 }).withMessage('Edges must be a list of at most 500 items'),
  body('edges.*.source').optional().isString().notEmpty(),
  body('edges.*.target').optional().isString().notEmpty(),
  ...(isCreate
    ? [body('generatedBy').optional().isIn(['manual', 'openrouter', 'gemini', 'rule-based'])]
    : [body('version').optional().isInt({ min: 1 }).withMessage('Version must be a positive integer')]),
];

// Fixed paths must be registered before /:id (spec.md §8.2).
router.get('/dashboard', workflowController.dashboard);
router.get('/catalog', workflowController.catalog);

router.get(
  '/',
  [
    query('status').optional().isIn(STATUSES),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
    query('search').optional().isString().isLength({ max: 100 }),
    query('tag').optional().isString().isLength({ max: 30 }),
    query('sort').optional().isIn(['updatedAt', '-updatedAt', 'createdAt', '-createdAt', 'name', '-name', '-lastExecutedAt']),
  ],
  validate,
  workflowController.list
);
router.post('/', workflowBody(true), validate, workflowController.create);
router.post(
  '/generate',
  generateLimiter,
  [
    body('prompt')
      .isString().withMessage('Describe the automation you want')
      .trim()
      .isLength({ min: 3, max: 2000 }).withMessage('Prompt must be 3-2000 characters'),
    body('save').optional().isBoolean().withMessage('save must be true or false'),
  ],
  validate,
  workflowController.generate
);

router.get('/:id', idParam, validate, workflowController.get);
router.put('/:id', idParam, workflowBody(false), validate, workflowController.update);
router.post('/:id/duplicate', idParam, validate, workflowController.duplicate);
router.post(
  '/:id/execute',
  runLimiter,
  idParam,
  body('input').optional().isObject().withMessage('input must be a JSON object'),
  validate,
  workflowController.execute
);
router.delete('/:id', idParam, validate, workflowController.remove);

module.exports = router;
