/** Provider registry: provider id -> BaseIntegration instance. */
const { GmailIntegration } = require('./gmailIntegration');
const { GoogleSheetsIntegration } = require('./googleSheetsIntegration');
const { SlackIntegration } = require('./slackIntegration');
const { DiscordIntegration } = require('./discordIntegration');

const providers = new Map(
  [new GmailIntegration(), new GoogleSheetsIntegration(), new SlackIntegration(), new DiscordIntegration()].map((p) => [p.id, p])
);

module.exports = {
  get: (id) => providers.get(id) || null,
  all: () => [...providers.values()],
  ids: () => [...providers.keys()],
};
