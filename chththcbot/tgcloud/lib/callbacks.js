// Every inline button (data prefixes):
//   ap ot os or      sign-in / link / merge approval, café opt-in, guest order     lib/auth.js
//   nt nm notif      notification toggles, mute everything, open the screen        lib/prefs.js
//   mute unmute      the buttons under each notification                           lib/prefs.js
//   dv rv rva rvy    devices                                                       lib/devices.js
//   ph phx           phone share                                                   lib/account.js
//   lang tip…        language and the ℹ️ About buttons

import { api } from 'sdk';
import { SOURCE_URL } from './config.js';
import { errorText, onApprove, onOptinSave, onOptinToggle, onOrder } from './auth.js';
import { onList, onRevoke, onRevokeAll, onRevokeAsk } from './devices.js';
import { onPhoneAsk, onPhoneClear } from './account.js';
import { localeFor, normalizeLocale, setLocale } from './i18n.js';
import { onMute, onMuteAll, onToggle, onUnmute, showPrefs } from './prefs.js';
import { aboutKeyboard, isTipCallback, onTipCallback } from './tips.js';
import { reportError } from './report.js';
import { answer } from './ui.js';
import { sendHome } from './private.js';

export default async function onCallback(q) {
  const data = String(q.data ?? '');
  const locale = await localeFor(q.from);
  const [head, ...args] = data.split(':');
  try {
    if (isTipCallback(data)) return await onTipCallback(q, locale, aboutKeyboard(locale, SOURCE_URL));
    switch (head) {
      case 'ap': return await onApprove(q, locale, args);
      case 'ot': return await onOptinToggle(q, locale, args);
      case 'os': return await onOptinSave(q, locale, args);
      case 'or': return await onOrder(q, locale, args);
      case 'nt': return await onToggle(q, locale, args);
      case 'nm': return await onMuteAll(q, locale);
      case 'notif': await answer(q); return await showPrefs(q.from, locale);
      case 'mute': return await onMute(q, locale, args);
      case 'unmute': return await onUnmute(q, locale, args);
      case 'dv': return await onList(q, locale);
      case 'rv': return await onRevoke(q, locale, args);
      case 'rva': return await onRevokeAsk(q, locale);
      case 'rvy': return await onRevokeAll(q, locale);
      case 'ph': return await onPhoneAsk(q, locale);
      case 'phx': return await onPhoneClear(q, locale);
      case 'lang': {
        const next = normalizeLocale(args[0]);
        await setLocale(q.from.id, next);
        await answer(q);
        return await sendHome(q.from, next);
      }
      default: return await answer(q);
    }
  } catch (e) {
    console.error('callback failed', head, e);
    await reportError('callback', e);
    await answer(q, errorText(locale, 'unavailable'));
    return null;
  }
}
