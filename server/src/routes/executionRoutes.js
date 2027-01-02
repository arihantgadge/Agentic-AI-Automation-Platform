const express = require('express');
const { param, query } = require('express-validator');
const executionController = require('../controllers/executionController');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { runLimiter } = require('../middleware/rateLimiter');
const { STATUSES, TERMINAL } = require('../models/Execution');

const router = express.Router();
router.use(requireAuth);

const idParam = [param('id').isMongoId().withMessage('Invalid execution id'), validate];

router.get(
  '/',
  [
    query('status').optional().isIn(STATUSES).withMessage(`status must be one of ${STATUSES.join(', ')}`),
    query('workflowId').optional().isMongoId(),
    query('sort').optional().isIn(['-createdAt', 'createdAt', '-durationMs', 'durationMs']),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
  ],
  validate,
  executionController.list
);
// `status` is required, so a bare DELETE can never wipe the whole history.
router.delete(
  '/',
  [
    query('status').isIn(TERMINAL).withMessage(`status must be one of ${TERMINAL.join(', ')}`),
    query('workflowId').optional().isMongoId().withMessage('Invalid workflow id'),
  ],
  validate,
  executionController.removeMany
);
router.get('/:id', idParam, executionController.get);
router.delete('/:id', idParam, executionController.remove);
router.get('/:id/timeline', idParam, executionController.timeline);
router.post('/:id/pause', idParam, executionController.pause);
router.post('/:id/resume', idParam, executionController.resume);
router.post('/:id/cancel', idParam, executionController.cancel);
router.post('/:id/retry', runLimiter, idParam, executionController.retry);

module.exports = router;
