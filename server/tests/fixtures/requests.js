/**
 * What people type into the Builder, and the workflow each request should become.
 *
 * First the request, then the steps it needs, in order. The rest is optional:
 *   categories, fields, to, channel, url, method, query   settings that the request spells out
 *   quoted                                                text in the request that the AI steps must work on
 *   says                                                  words that the sent message must contain
 */
const startsWith = (starts) => (request, steps, settings = {}) => [request, { starts, steps, ...settings }];

const onEmail = startsWith('email');
const onSlack = startsWith('slack');
const onWebhook = startsWith('webhook');
const onSchedule = startsWith('schedule');
const byHand = startsWith('manual');

const REQUESTS = [
  // ---- a new email
  onEmail('When a new email arrives, classify it, extract the fields, summarize it, add a row to my Google Sheet and post to Slack', 'classify > extract > summarize > sheet > slack'),
  onEmail('When a new email arrives, summarize it and post it to #general', 'summarize > slack', { channel: '#general' }),
  onEmail('When a new email arrives, summarize the email and post to #general', 'summarize > slack'),
  onEmail('When I receive an email, summarize it and post to #general', 'summarize > slack'),
  onEmail('When customers email us, summarize the email and post it to #support', 'summarize > slack', { channel: '#support' }),
  onEmail('When a new email arrives, summarize it, classify it as urgent, normal or low and post to #general', 'summarize > classify > slack', { categories: 'urgent, normal, low' }),
  onEmail('When a new email arrives, summarize it, wait 5 seconds and post to Slack', 'summarize > wait > slack'),
  onEmail('When a new email arrives, summarize it and write it to my Google Sheet', 'summarize > sheet'),
  onEmail('When a new email arrives, generate a short summary and post it to #general', 'summarize > slack'),
  onEmail("When a new email arrives, summarize it and post it to the team's channel #general so they don't miss it", 'summarize > slack', { channel: '#general' }),
  onEmail('When a new email arrives, summarize it and send it to our reporting webhook https://hooks.example.com/in', 'summarize > web', { method: 'POST' }),
  onEmail('When a new email arrives, summarize it, draft a reply and post both to #support', 'summarize > write > slack'),
  onEmail('When a new email arrives, draft a reply and send it to me@example.com', 'write > email', { to: 'me@example.com' }),
  onEmail('When a new email arrives, translate it to English and post to #general', 'write > slack'),
  onEmail('When a new email arrives, post it to #general', 'slack', { channel: '#general' }),
  onEmail('When a new email arrives, post it to #ideas on Discord', 'discord'),
  onEmail('When a new email arrives, add a row to my Google Sheet', 'sheet'),
  onEmail('When a new email arrives, forward it to me@example.com', 'email', { to: 'me@example.com' }),
  onEmail('When a new email arrives, post it to https://hooks.example.com/in', 'web', { method: 'POST', url: 'https://hooks.example.com/in' }),
  onEmail('When a new email arrives, send "We got your email" to me@example.com', 'email', { quoted: 'We got your email', says: 'We got your email' }),
  onEmail('When a new email arrives, reply with "Thanks, we will get back to you"', 'email', { quoted: 'Thanks, we will get back to you', says: 'Thanks, we will get back to you' }),
  onEmail('When a new email arrives, post it to #general, then summarize it and email the summary to me@example.com', 'slack > summarize > email', { to: 'me@example.com' }),

  // ---- only some emails: the filter comes from the request, and the sender is not the recipient
  onEmail('When an email from billing@acme.example arrives, summarize it and email it to me@example.com', 'summarize > email', { query: 'from:billing@acme.example', to: 'me@example.com' }),
  onEmail('When an email with "refund" in the subject arrives, summarize it and post to #support', 'summarize > slack', { query: 'subject:"refund"' }),

  // ---- sorting emails
  onEmail('When a new email arrives, classify it as urgent or normal and post it to #general', 'classify > slack', { categories: 'urgent, normal' }),
  onEmail('When a new email arrives, classify it as urgent or not and post to #general', 'classify > slack', { categories: 'urgent, not urgent' }),
  onEmail('When a new email arrives, classify it as spam or not spam and post it to #general', 'classify > slack', { categories: 'spam, not spam' }),
  onEmail('When a new email arrives, classify it as spam or genuine and add it to my Google Sheet', 'classify > sheet', { categories: 'spam, genuine' }),
  onEmail('When a new email arrives, classify it as genuine or spam and save it to my spreadsheet', 'classify > sheet', { categories: 'genuine, spam' }),
  onEmail('When a new email arrives, classify it into billing issue, bug report or feature request and post to #support', 'classify > slack', { categories: 'billing issue, bug report, feature request' }),
  onEmail('When a new email arrives, analyse the sentiment and post it to #general', 'classify > slack', { categories: 'positive, neutral, negative' }),
  onEmail('When a new email arrives, classify it as urgent or normal and if the message is urgent post it to #alerts', 'classify > slack', { channel: '#alerts' }),
  onEmail('When a new email arrives, classify it as urgent or normal and if the email is urgent send a Slack message to #alerts', 'classify > slack', { channel: '#alerts', categories: 'urgent, normal' }),

  // ---- taking fields out of emails
  onEmail('When a new email arrives, extract the name and phone number and add them to my spreadsheet', 'extract > sheet', { fields: 'name, phoneNumber' }),
  onEmail('When a new email arrives, extract the name and phone number and add them to my Google Sheet', 'extract > sheet', { fields: 'name, phoneNumber' }),
  onEmail('When a new email arrives, extract the order number, customer name and total from it, then add a row to my sheet', 'extract > sheet', { fields: 'orderNumber, customerName, total' }),
  onEmail('When a new email arrives, extract the key details and post them to #general', 'extract > slack'),
  onEmail('When a new email arrives, extract the name, summarize it and post to #general', 'extract > summarize > slack', { fields: 'name' }),
  onEmail('When a new email arrives, extract the name and email and send them to https://hooks.example.com/in', 'extract > web', { method: 'POST', fields: 'name, email' }),

  // ---- invoices: by design they come by email, and end in a sheet row and a message (docs/spec-original.md)
  onEmail('When a new invoice email arrives, extract the amount and append it to my Invoices sheet, then post a summary to #finance on Slack', 'extract > sheet > summarize > slack', { channel: '#finance' }),
  onEmail('When an invoice email arrives, extract the amount, add a row to the Invoices sheet and post a summary to #finance', 'extract > sheet > summarize > slack', { channel: '#finance' }),
  onEmail('When an invoice email arrives, extract the vendor name, total and due date and add a row to my sheet and post to #finance', 'extract > sheet > slack', { fields: 'vendorName, total, dueDate' }),
  onEmail('When an invoice email arrives, summarize it and add a row to my sheet', 'extract > summarize > sheet > slack'),
  onEmail('invoice routing', 'extract > sheet > slack', { query: 'subject:invoice' }),
  onEmail('Route invoices to my Google Sheet and Slack', 'extract > sheet > slack'),
  onEmail('Extract the amount from invoices and add it to my Invoices sheet, then tell #finance', 'extract > sheet > slack'),

  // ---- the delivery is named before the thing that is delivered
  onEmail('When a new email arrives, post to Slack a summary of it', 'summarize > slack'),
  onEmail('When a new email arrives, add a row to my Google Sheet with a summary', 'summarize > sheet'),
  onSlack('When a new Slack message is posted in #support, email me@example.com a summary', 'summarize > email', { to: 'me@example.com' }),
  onSchedule('Every day at 9am email me a summary of https://example.com/news', 'web > summarize > email', { method: 'GET' }),
  onSchedule('Every day at 9am post to #general a summary of https://example.com/news.', 'web > summarize > slack', { method: 'GET', url: 'https://example.com/news' }),
  onSchedule('Every morning send an email to me@example.com with a summary of https://example.com/news', 'web > summarize > email', { to: 'me@example.com' }),
  onSchedule('Every weekday at 9am send a summary of https://example.com/news to me@example.com', 'web > summarize > email', { to: 'me@example.com' }),
  onSchedule('Every day at 9am email me a summary of https://example.com/news and post it to #general', 'web > summarize > email > slack', { method: 'GET' }),
  onSchedule('Read my Google Sheet every morning at 8 and email me a summary', 'read sheet > summarize > email'),

  // ---- a new Slack message: the channel it comes from is not always the one to post to
  onSlack('When a new Slack message is posted in #support, classify it as urgent or normal', 'classify', { categories: 'urgent, normal' }),
  onSlack('When a new Slack message is posted in #support, classify it as bug, question or praise and summarize it', 'classify > summarize', { categories: 'bug, question, praise' }),
  onSlack('When a new Slack message is posted in #support, classify it as bug, question or praise and post it to #triage', 'classify > slack', { categories: 'bug, question, praise', channel: '#triage' }),
  onSlack('When a new Slack message is posted in #support, classify it as urgent or normal and email it to me@example.com', 'classify > email'),
  onSlack('When a new Slack message is posted in #support, summarize it and add a row to my Google Sheet', 'summarize > sheet'),
  onSlack('When a new Slack message is posted in #support, draft a reply and post it to #support-drafts', 'write > slack', { channel: '#support-drafts' }),
  onSlack('When a new Slack message is posted in #support, reply with "See #faq"', 'slack', { channel: '#support', quoted: 'See #faq', says: 'See #faq' }),
  onSlack('When a new Slack message is posted in #sales, extract the name and email and add a row to my sheet', 'extract > sheet', { fields: 'name, email' }),
  onSlack('When a Slack message is posted in #ideas, draft a reply and post it to Discord', 'write > discord'),
  onSlack('When a new message comes in on Slack, summarize it and email it to me@example.com', 'summarize > email', { to: 'me@example.com' }),

  // ---- a call from another program
  onWebhook('When a webhook is received, extract the name and email, add a row to my Google Sheet and post to #leads on Slack', 'extract > sheet > slack', { fields: 'name, email', channel: '#leads' }),
  onWebhook('When a webhook is called, summarize it and email it to me@example.com', 'summarize > email'),
  onWebhook('When an HTTP request arrives, summarize it and post to #general', 'summarize > slack'),

  // ---- at a set time
  onSchedule('Every weekday at 9am summarize https://example.com/news and email the summary to me@example.com', 'web > summarize > email', { method: 'GET', url: 'https://example.com/news' }),
  onSchedule('Every day at 9am summarize https://example.com/news and post it to #general', 'web > summarize > slack', { method: 'GET', url: 'https://example.com/news' }),
  onSchedule('Every day at 9am summarize https://example.com/#top and post it to #general', 'web > summarize > slack', { url: 'https://example.com/#top', channel: '#general' }),
  onSchedule('Every day at 9am summarize https://example.com/news and post "Daily news" to #general', 'web > summarize > slack', { quoted: 'Daily news', says: 'Daily news' }),
  onSchedule('Every Monday at 10am read my Google Sheet, summarize it and post to #general', 'read sheet > summarize > slack'),
  onSchedule('Every Sunday at 7pm summarize my Google Sheet and post it on Discord', 'read sheet > summarize > discord'),
  onSchedule('Every Monday write a short motivational message and post it to #general', 'write > slack'),
  onSchedule("Every Monday write a post about the team's goals and what's next and post it to #general", 'write > slack'),
  onSchedule('Every Monday write a post titled "Good morning team" and post it to #general', 'write > slack', { quoted: 'Good morning team' }),
  onSchedule('Every Friday write a blog post about AI, summarize it and post to #marketing', 'write > summarize > slack', { channel: '#marketing' }),
  onSchedule('Generate a weekly report from https://api.example.com/report and email it to boss@example.com', 'web > write > email', { method: 'GET', to: 'boss@example.com' }),
  onSchedule('Every day at 6pm add a row to my Google Sheet', 'sheet'),
  onSchedule('Every Monday send an invoice reminder to bob@example.com saying "Your invoice is due"', 'email', { to: 'bob@example.com', quoted: 'Your invoice is due', says: 'Your invoice is due' }),

  // ---- started by hand
  byHand('Send an email to me@example.com', 'email', { to: 'me@example.com' }),
  byHand('send an email to bob@example.com', 'email', { to: 'bob@example.com' }),
  byHand("Send an email to me@example.com saying \"Thanks, we're on it\"", 'email', { quoted: "Thanks, we're on it", says: "Thanks, we're on it" }),
  byHand('Send an invoice reminder email to bob@example.com', 'email', { to: 'bob@example.com' }),
  byHand('Draft an invoice reminder and email it to bob@example.com', 'write > email', { to: 'bob@example.com' }),
  byHand('Post "Deploy finished" to #releases on Slack', 'slack', { channel: '#releases', quoted: 'Deploy finished', says: 'Deploy finished' }),
  byHand('Post "We are #hiring, write to jobs@acme.example" to #general and email it to bob@example.com', 'slack > email', { channel: '#general', to: 'bob@example.com', quoted: 'We are #hiring, write to jobs@acme.example', says: 'We are #hiring, write to jobs@acme.example' }),
  byHand('summarize "Q3 revenue grew 12%" and email it to me@example.com and post it to #general', 'summarize > email > slack', { quoted: 'Q3 revenue grew 12%' }),
  byHand('classify "My order never arrived" as complaint or praise and post to #support', 'classify > slack', { categories: 'complaint, praise', quoted: 'My order never arrived' }),
  byHand('Extract the amount from "Invoice 12: total 500 USD" and post it to #finance', 'extract > slack > sheet', { quoted: 'Invoice 12: total 500 USD' }),
  byHand('Write a haiku about rain and email it to me@example.com', 'write > email'),
  byHand('send a message to Slack', 'slack'),
  byHand('notify the team on Discord', 'discord'),
  byHand('append a row to my spreadsheet', 'sheet'),
  byHand('something nobody planned for', 'write'),
];

/** Nobody can know which text is meant here, so the box must stay empty for the user to fill in. */
const UNCLEAR_REQUESTS = [
  'Every morning summarize our sales and post to #sales',
  'Classify customer feedback as positive or negative and email it to me@example.com',
];

module.exports = { REQUESTS, UNCLEAR_REQUESTS };
