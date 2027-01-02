const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const compression = require('compression');

const { env } = require('./config/env');
const { globalLimiter } = require('./middleware/rateLimiter');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const healthRoutes = require('./routes/healthRoutes');
const authRoutes = require('./routes/authRoutes');
const workflowRoutes = require('./routes/workflowRoutes');
const executionRoutes = require('./routes/executionRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const integrationRoutes = require('./routes/integrationRoutes');
const { redactUrl } = require('./utils/redactUrl');

const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: env.clientUrls, credentials: true }));
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use((req, _res, next) => {
  req.body ??= {}; // Express 5 leaves it undefined when a request has no body
  next();
});
// OAuth callbacks carry one-time codes in the URL.
app.use(morgan(env.isProduction ? 'combined' : 'dev', { stream: { write: (line) => process.stdout.write(redactUrl(line)) } }));

app.use('/api/health', healthRoutes);
app.use('/api', globalLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/workflows', workflowRoutes);
app.use('/api/executions', executionRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/integrations', integrationRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
