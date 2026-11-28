// Everything that happens in a group or supergroup: commands, the quiet filters, newcomers.

import { api, BotApiError } from 'sdk';
import { BOT_USERNAME } from './config.js';
import { isRightsError } from './mod.js';
import { makeCtx } from './ctx.js';
import { cmdAdd, cmdBalance, cmdCurrency, cmdHistory, cmdJoin, cmdLeave, cmdMembers, cmdRestore, cmdSettle, cmdUndo, customReply } from './expense.js';
import { cmdDelNote, cmdDelList, cmdList, cmdLists, cmdNote, cmdNotes, cmdRmItem } from './lists.js';
import { cmdClosePoll, cmdPoll } from './polls.js';
import { cmdEndEvent, cmdEvent, cmdEvents } from './events.js';
import { cmdBirthday, cmdBirthdays, cmdRemind, cmdReminders, cmdTimezone } from './reminders.js';
import { cmdKick, cmdMute, cmdMuteTime, cmdResetWarns, cmdSetLog, cmdUnmute, cmdUnwarn, cmdWarn, cmdWarnLimit, cmdWarns } from './modcmds.js';
import { cmdLock, cmdQuiet, cmdUnlock, syncQuiet } from './lock.js';
import { cmdPurge } from './purge.js';
import { cmdReport, cmdReports } from './reports.js';
import { cmdAntiFlood, cmdAntiForward, cmdAntiLink, cmdCleanup, cmdMedia, cmdSettings } from './panel.js';
import { cmdCloseTopic, cmdNewTopic, cmdRenameTopic, cmdReopenTopic } from './topics.js';
import { cmdSetRules, cmdRules, cmdSetWelcome, cmdWelcome, sendWelcome } from './welcome.js';
import { cmdGate, gateNewcomer } from './gate.js';
import { screen } from './guard.js';
import { ensurePool, getPool, migratePool, updatePool } from './ledger.js';
import { normalizeLocale, languageKeyboard } from './i18n.js';
import { parseCommand } from './parse.js';
import { reportError } from './report.js';
import { aboutKeyboard } from './tips.js';
import { SOURCE_URL } from './config.js';
import { t } from './strings.js';
import { threadOf } from './chat.js';

export const helpTopic = (args) => (/^(expenses?|split|money)$/i.test(args.trim()) ? 'help_expense' : 'help');

async function cmdLanguage(ctx) {
  if (!(await ctx.needAdmin())) return;
  await ctx.reply(ctx.t('choose_pool_language'), { reply_markup: languageKeyboard('gl') });
}

const cmdStart = (ctx) => ctx.say(ctx.t('group_welcome'));
const cmdHelp = (ctx) => ctx.reply(ctx.t(helpTopic(ctx.args)));
const cmdAbout = (ctx) => ctx.reply(ctx.t('about'), { reply_markup: aboutKeyboard(ctx.locale, SOURCE_URL) });

/** Command name → handler. A handler gets the context of lib/ctx.js and answers in the group. */
export const COMMANDS = {
  start: cmdStart, help: cmdHelp, about: cmdAbout, language: cmdLanguage, settings: cmdSettings,
  join: cmdJoin, leave: cmdLeave, members: cmdMembers, add: cmdAdd, balance: cmdBalance, balances: cmdBalance,
  settle: cmdSettle, history: cmdHistory, undo: cmdUndo, restore: cmdRestore, currency: cmdCurrency,
  poll: cmdPoll, closepoll: cmdClosePoll,
  event: cmdEvent, events: cmdEvents, endevent: cmdEndEvent,
  remind: cmdRemind, reminders: cmdReminders, birthday: cmdBirthday, birthdays: cmdBirthdays, timezone: cmdTimezone,
  list: cmdList, lists: cmdLists, dellist: cmdDelList, rmitem: cmdRmItem, note: cmdNote, notes: cmdNotes, delnote: cmdDelNote,
  warn: cmdWarn, unwarn: cmdUnwarn, warns: cmdWarns, resetwarns: cmdResetWarns, mute: cmdMute, unmute: cmdUnmute, kick: cmdKick,
  warnlimit: cmdWarnLimit, mutetime: cmdMuteTime, setlog: cmdSetLog,
  lock: cmdLock, unlock: cmdUnlock, quiet: cmdQuiet, purge: cmdPurge, report: cmdReport, reports: cmdReports,
  antilink: cmdAntiLink, antiflood: cmdAntiFlood, antiforward: cmdAntiForward, media: cmdMedia, cleanup: cmdCleanup, gate: cmdGate,
  welcome: cmdWelcome, setwelcome: cmdSetWelcome, setrules: cmdSetRules, rules: cmdRules,
  newtopic: cmdNewTopic, closetopic: cmdCloseTopic, reopentopic: cmdReopenTopic, renametopic: cmdRenameTopic,
};

async function runCommand(message, pool, command) {
  const run = COMMANDS[command.cmd];
  if (!run) return;
  const ctx = makeCtx({ message, pool, cmd: command.cmd, args: command.args, text: message.text });
  try {
    await run(ctx);
  } catch (e) {
    if (isRightsError(e)) return ctx.reply(ctx.t('err_bot_rights')).catch(() => {});
    console.error(`/${command.cmd} failed`, e);
    await reportError(`cmd.${command.cmd}`, e);
    if (e instanceof BotApiError && e.code === 403) return;
    await ctx.reply(ctx.t('err_generic')).catch(() => {});
  }
}

async function onJoin(message, pool) {
  const threadId = threadOf(message);
  for (const user of message.new_chat_members ?? []) {
    if (user.is_bot) continue;
    try {
      if (!(await gateNewcomer(pool, user, threadId))) await sendWelcome(pool, user, threadId);
    } catch (e) {
      if (isRightsError(e)) {
        await api.sendMessage({ chat_id: pool.chatId, text: t(pool.locale, 'err_bot_rights'), parse_mode: 'HTML' }).catch(() => {});
        await sendWelcome(pool, user, threadId).catch(() => {});
      } else {
        console.error('join handling failed', e);
        await reportError('join', e);
      }
    }
  }
}

export async function onGroup(message) {
  if (message.migrate_to_chat_id) {
    await migratePool(message.chat.id, message.migrate_to_chat_id);
    return;
  }
  if (message.from?.is_bot && message.from.id !== message.chat.id) return;
  const first = message.from ? normalizeLocale(message.from.language_code) : 'en';
  let pool = await ensurePool(message.chat, { by: message.from?.id ?? null, locale: first });
  pool = await syncQuiet(pool);
  if (message.new_chat_members) return onJoin(message, pool);
  if (await screen(message, pool)) return;
  const command = parseCommand(message.text, BOT_USERNAME);
  if (command) return runCommand(message, pool, command);
  if (message.text && message.reply_to_message) {
    await customReply(makeCtx({ message, pool, cmd: '', args: '', text: message.text })).catch((e) => console.warn('custom reply failed', e.message));
  }
}

export async function onEditedGroup(message) {
  const pool = await getPool(message.chat.id);
  if (!pool) return;
  await screen(message, pool, { edited: true });
}

