// endpoints/setup.js — one-off: applies the bot profile (descriptions in every language and the
// private command menu).
//
//   npx tgcloud run endpoints/setup '{}'
//
// Only for `tgcloud run`: calls from a Mini App carry initData and are refused.

import { api, EndpointError } from 'sdk';

const PROFILE = {
  en: ['Sign in to CHTH Café, Gym and Shop with one tap, link Google and Telegram, manage your devices and choose your notifications. Nothing is sent to you unless you turn it on. Open a CHTH site and tap Sign in with Telegram, or send /start.',
    'One-tap sign-in, devices and notifications for CHTH | @chthober'],
  fa: ['با یه لمس وارد کافه، باشگاه و فروشگاه CHTH شو، گوگل و تلگرامت رو وصل کن، دستگاه‌هات رو مدیریت کن و اعلان‌هات رو انتخاب کن. تا خودت روشن نکنی چیزی برات نمی‌فرستم. یکی از سایت‌های CHTH رو باز کن و «ورود با تلگرام» رو بزن، یا /start بفرست.',
    'ورود با یه لمس، دستگاه‌ها و اعلان‌های CHTH | @chthober'],
  ar: ['سجّل الدخول إلى مقهى CHTH ونادي CHTH ومتجر CHTH بلمسة واحدة، واربط Google وتيليجرام، وأدر أجهزتك واختر إشعاراتك. لا يُرسَل إليك شيء ما لم تفعّله. افتح موقع CHTH واضغط «تسجيل الدخول عبر تيليجرام» أو أرسل /start.',
    'دخول بلمسة واحدة وأجهزة وإشعارات CHTH | @chthober'],
  ru: ['Входите в CHTH Café, Gym и Shop одним нажатием, связывайте Google и Telegram, управляйте устройствами и выбирайте уведомления. Ничего не приходит, пока вы сами не включите. Откройте сайт CHTH и нажмите «Войти через Telegram» или отправьте /start.',
    'Вход одним нажатием, устройства и уведомления CHTH | @chthober'],
  es: ['Entra a CHTH Café, Gym y Shop con un toque, enlaza Google y Telegram, gestiona tus dispositivos y elige tus notificaciones. No se te envía nada hasta que lo actives. Abre un sitio de CHTH y toca «Iniciar sesión con Telegram», o envía /start.',
    'Acceso con un toque, dispositivos y avisos de CHTH | @chthober'],
};

const COMMANDS = {
  en: [['account', 'Your CHTH account'], ['notifications', 'Choose what I send you'], ['devices', 'Browsers signed in'], ['about', 'About, privacy and source code'], ['language', 'Change the language']],
  fa: [['account', 'حساب CHTH تو'], ['notifications', 'انتخاب اینکه چی برات بفرستم'], ['devices', 'مرورگرهای واردشده'], ['about', 'دربارهٔ ربات، حریم خصوصی و کد منبع'], ['language', 'تغییر زبان']],
  ar: [['account', 'حسابك على CHTH'], ['notifications', 'اختر ما أرسله إليك'], ['devices', 'المتصفحات المسجّلة'], ['about', 'عن البوت والخصوصية والشيفرة'], ['language', 'تغيير اللغة']],
  ru: [['account', 'Ваш аккаунт CHTH'], ['notifications', 'Что я вам присылаю'], ['devices', 'Вошедшие браузеры'], ['about', 'О боте, приватность и исходный код'], ['language', 'Сменить язык']],
  es: [['account', 'Tu cuenta CHTH'], ['notifications', 'Elige qué te envío'], ['devices', 'Navegadores con sesión'], ['about', 'Acerca de, privacidad y código'], ['language', 'Cambiar el idioma']],
};

export { COMMANDS, PROFILE };

export default async function (input, ctx) {
  if (ctx?.initData) throw new EndpointError('Not available', { code: 'FORBIDDEN' });
  const done = [];
  await api.setChatMenuButton({ menu_button: { type: 'commands' } });
  done.push('menu button: commands');
  for (const lang of [null, 'en', 'fa', 'ar', 'ru', 'es']) {
    const key = lang ?? 'en';
    const [description, short_description] = PROFILE[key];
    const language_code = lang ?? undefined;
    await api.setMyDescription({ description, language_code });
    await api.setMyShortDescription({ short_description, language_code });
    await api.setMyCommands({ commands: COMMANDS[key].map(([command, description]) => ({ command, description })), scope: { type: 'all_private_chats' }, language_code });
    done.push(`description and commands (${lang ?? 'default'})`);
  }
  return { done };
}
