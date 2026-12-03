const express = require('express');
const { body } = require('express-validator');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { loginLimiter, registerLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

const emailRule = body('email')
  .trim()
  .notEmpty().withMessage('Email is required')
  .isEmail().withMessage('Enter a valid email address')
  .normalizeEmail({ gmail_remove_dots: false });

router.post(
  '/register',
  registerLimiter,
  [
    body('name').trim().notEmpty().withMessage('Name is required')
      .isLength({ max: 100 }).withMessage('Name must be at most 100 characters'),
    emailRule,
    body('password')
      .isString().withMessage('Password is required')
      .isLength({ min: 8, max: 128 }).withMessage('Password must be 8-128 characters')
      .matches(/[A-Za-z]/).withMessage('Password must contain at least one letter')
      .matches(/\d/).withMessage('Password must contain at least one number'),
  ],
  validate,
  authController.register
);

router.post(
  '/login',
  loginLimiter,
  [
    emailRule,
    body('password').isString().notEmpty().withMessage('Password is required'),
  ],
  validate,
  authController.login
);

router.get('/me', requireAuth, authController.me);

module.exports = router;
