// What the CHTH hub can ask of this bot (see hub_command.js). Counts only: never message text,
// expenses, notes or names.

import { db } from 'sdk';
import { eq, isNull } from 'sdk/db';
import { events, expenses, hubCommands, lists, members, notes, pools, reminders, reports, warns } from '../schema.js';
import { makeClaim, standard } from './hub_admin_kit.js';

export const claim = makeClaim(db, hubCommands);

async function metrics() {
  const [chats, people, expenseRows, eventRows, open, listRows, noteRows, warnRows, reportRows] = await Promise.all([
    db.$count(pools, eq(pools.active, 1)),
    db.$count(members, eq(members.active, 1)),
    db.$count(expenses, isNull(expenses.deletedAt)),
    db.$count(events),
    db.$count(reminders, isNull(reminders.firedAt)),
    db.$count(lists),
    db.$count(notes),
    db.$count(warns),
    db.$count(reports, eq(reports.status, 'open')),
  ]);
  return {
    chats: Number(chats),
    poolMembers: Number(people),
    expenses: Number(expenseRows),
    events: Number(eventRows),
    pendingReminders: Number(open),
    lists: Number(listRows),
    notes: Number(noteRows),
    activeWarnings: Number(warnRows),
    openReports: Number(reportRows),
  };
}

export const handlers = standard({
  name: 'chthgpbot',
  version: '1.0.0',
  metrics,
});
