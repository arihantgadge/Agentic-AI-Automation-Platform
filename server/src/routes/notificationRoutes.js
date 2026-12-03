const express = require('express');
const { param, query } = require('express-validator');
const notificationController = require('../controllers/notificationController');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  [query('limit').optional().isInt({ min: 1, max: 100 }), query('unreadOnly').optional().isIn(['true', 'false'])],
  validate,
  notificationController.list
);
// Fixed path before /:id
router.patch('/read-all', notificationController.markAllRead);
router.patch('/:id/read', param('id').isMongoId().withMessage('Invalid notification id'), validate, notificationController.markRead);

module.exports = router;
